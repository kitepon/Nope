// Amazonアダプタ（src/adapters/amazon.js）のユニットテスト。
// getItemId・resolveSource のロジックを vm でサンドボックス実行して検証する。
// 実地確認: fetch() は同一オリジン（www.amazon.co.jp）で CORS なし、
//           SSR HTML に &amp;seller={id} と id="sellerProfileTriggerId" が含まれることを
//           agent-browser で確認済み（sumire 2026-08-11）。
//           seller は buy box で表示中のオファーの「販売元」欄（最初の
//           odf-feature-text-desktop-merchant-info）だけから取る（Playwright 実測 2026-12-05）。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';

const SRC = path.join(import.meta.dirname, '..', '..', 'src', 'adapters', 'amazon.js');

function loadAdapter(fetchImpl) {
  let captured = null;
  const context = vm.createContext({
    console,
    fetch: fetchImpl || (() => Promise.reject(new Error('fetch not mocked'))),
    CB_SEARCH: {
      init(opts) { captured = opts.adapter; return { start() {} }; },
    },
  });
  vm.runInContext(readFileSync(SRC, 'utf8'), context);
  return captured;
}

function makeCard(asin) {
  return {
    getAttribute: (attr) => attr === 'data-asin' ? (asin || null) : null,
  };
}

// 表示中オファーの「販売元」欄（実測 DOM の開始タグ）
const MERCHANT_INFO_OPEN = `<div class="offer-display-feature-text a-size-small" offer-display-feature-name="desktop-merchant-info" data-csa-c-type="widget"
     data-csa-c-slot-id="odf-feature-text-desktop-merchant-info" data-csa-c-content-id="desktop-merchant-info">`;

// Amazon 実測レスポンスに近い HTML 断片
function makeAmazonHtml(sellerId, sellerName) {
  return `<html><body>${MERCHANT_INFO_OPEN}
    <a href='/gp/help/seller/at-a-glance.html/ref=dp_merchant_link?ie=UTF8&amp;seller=${sellerId}&amp;asin=B0CT857V89&amp;ref_=dp_merchant_link&amp;isAmazonFulfilled=1'
       id='sellerProfileTriggerId' class='a-size-small a-link-normal'>${sellerName}</a>
  </div></body></html>`;
}

test('Amazon: siteKeyが正しい', () => {
  const adapter = loadAdapter();
  assert.equal(adapter.siteKey, 'amazon');
});

test('Amazon: 検索面だけを対象とし商品詳細面を除外する', () => {
  const adapter = loadAdapter();

  assert.equal(adapter.isTargetPage({ pathname: '/s' }), true);
  assert.equal(adapter.isTargetPage({ pathname: '/s/' }), true);
  assert.equal(adapter.isTargetPage({ pathname: '/dp/B0CT857V89' }), false);
});

test('Amazon: matchesに www.amazon.co.jp を含む', () => {
  const adapter = loadAdapter();
  assert.ok(adapter.matches.some((m) => m.includes('amazon.co.jp')));
});

test('Amazon: getWrapperはcardをそのまま返す', () => {
  const adapter = loadAdapter();
  const card = { tagName: 'DIV' };
  assert.equal(adapter.getWrapper(card), card);
});

test('Amazon: resolver.typeがasync_resolve', () => {
  const adapter = loadAdapter();
  assert.equal(adapter.resolver.type, 'async_resolve');
});

test('Amazon: getItemId — data-asin 属性から ASIN を取得', () => {
  const adapter = loadAdapter();
  const card = makeCard('B0CT857V89');
  assert.equal(adapter.resolver.getItemId(card), 'B0CT857V89');
});

test('Amazon: getItemId — data-asin が無ければ null', () => {
  const adapter = loadAdapter();
  const card = makeCard(null);
  assert.equal(adapter.resolver.getItemId(card), null);
});

test('Amazon: resolveSource — sellerIdとsellerNameを取得できる', async () => {
  const html = makeAmazonHtml('A3EMK34PT3V85P', 'HK-JIMI');
  const fetchMock = async (url) => {
    assert.ok(url.includes('B0CT857V89'), 'URL に ASIN が含まれること');
    return { ok: true, text: async () => html };
  };
  const adapter = loadAdapter(fetchMock);
  const result = await adapter.resolver.resolveSource('B0CT857V89');
  assert.equal(result.sourceId, 'A3EMK34PT3V85P');
  assert.equal(result.sourceName, 'HK-JIMI');
});

test('Amazon: resolveSource — &amp; でなく ? でも sellerId を取得できる', async () => {
  // ?seller= 形式のパターンも許容（実装の堅牢性確認）
  const html = `<html><body>${MERCHANT_INFO_OPEN}
    <a href='?seller=ABCDEFGHIJ12' id='sellerProfileTriggerId'>テスト販売者</a>
  </div></body></html>`;
  const fetchMock = async () => ({ ok: true, text: async () => html });
  const adapter = loadAdapter(fetchMock);
  const result = await adapter.resolver.resolveSource('B0XXXXXXXX');
  assert.equal(result.sourceId, 'ABCDEFGHIJ12');
  assert.equal(result.sourceName, 'テスト販売者');
});

test('Amazon: resolveSource — seller ID が無ければ正常なseller不在としてnull', async () => {
  const html = '<html><body><p>商品が見つかりません</p></body></html>';
  const fetchMock = async () => ({ ok: true, text: async () => html });
  const adapter = loadAdapter(fetchMock);
  assert.equal(await adapter.resolver.resolveSource('B0NOTFOUND'), null);
});

test('Amazon: resolveSource — 表示中オファーがAmazon直販なら、中古オファーの出品者を拾わずnull', async () => {
  // 実測 B01N12G06K（2026-12-05）を短縮: 新品は Amazon.co.jp 販売、中古行に別出品者の seller= がある
  const html = `<html><body>
    <div id="newAccordionRow_0">${MERCHANT_INFO_OPEN}
      <div class="offer-display-feature-text a-spacing-none odf-truncation-popover">
        <span class="a-size-small offer-display-feature-text-message"><a href='/gp/help/customer/display.html?ie=UTF8&amp;nodeId=643004'>Amazon.co.jp</a></span> </div>
    </div><div offer-display-feature-name="desktop-return-info"></div></div>
    <div id="usedAccordionRow">
      <a aria-label="配送料と配送方法の詳細" target="_blank" href="/gp/aag/details/?seller=ASURCNKLAN4P7&amp;sshmPath=shipping-rates">詳細を見る</a>
      <div id="merchant-info"><a class="a-link-normal" href="/sp?marketplaceID=A1VC38T7YXB528&amp;seller=ASURCNKLAN4P7&amp;ref_=dp_merchant_link&amp;asin=B01N12G06K"><span>お宝市番館三重本店</span></a><span> が販売、発送します。</span></div>
    </div>
  </body></html>`;
  const fetchMock = async () => ({ ok: true, text: async () => html });
  const adapter = loadAdapter(fetchMock);
  assert.equal(await adapter.resolver.resolveSource('B01N12G06K'), null);
});

test('Amazon: resolveSource — 表示中オファーの出品者を取り、別オファーの出品者を取らない', async () => {
  // 実測 B0HKMQDGPV（2026-12-05）を短縮: プライム価格行（表示中）は XUJETFOR、非セール価格行は PinHope
  const sellerLink = (id, name) => `<a href='/gp/help/seller/at-a-glance.html/ref=dp_merchant_link?ie=UTF8&amp;seller=${id}&amp;asin=B0HKMQDGPV&amp;ref_=dp_merchant_link&amp;isAmazonFulfilled=1' id='sellerProfileTriggerId' class='a-size-small a-link-normal offer-display-feature-text-message'>${name}</a>`;
  const html = `<html><body>
    <div id="primeSavingsUpsellAccordionRow">${MERCHANT_INFO_OPEN}
      <div class="offer-display-feature-text a-spacing-none odf-truncation-popover aok-inline-block">
        ${sellerLink('AJGZ4YSR5VGQ5', 'XUJETFOR')} </div>
    </div><div offer-display-feature-name="desktop-return-info"></div></div>
    <div id="newAccordionRow_1">${MERCHANT_INFO_OPEN}
      <div class="offer-display-feature-text a-spacing-none odf-truncation-popover aok-inline-block">
        ${sellerLink('A2ZPN3KCJGGSCT', 'PinHope')} </div>
    </div></div>
  </body></html>`;
  const fetchMock = async () => ({ ok: true, text: async () => html });
  const adapter = loadAdapter(fetchMock);
  const result = await adapter.resolver.resolveSource('B0HKMQDGPV');
  assert.equal(result.sourceId, 'AJGZ4YSR5VGQ5');
  assert.equal(result.sourceName, 'XUJETFOR');
});

test('Amazon: resolveSource — 販売元欄が無ければ他の seller= があっても null', async () => {
  const html = `<html><body>
    <a href="/gp/aag/details/?seller=ASURCNKLAN4P7&amp;sshmPath=shipping-rates">詳細を見る</a>
  </body></html>`;
  const fetchMock = async () => ({ ok: true, text: async () => html });
  const adapter = loadAdapter(fetchMock);
  assert.equal(await adapter.resolver.resolveSource('B0XXXXXXXX'), null);
});

test('Amazon: seller不在の集約警告policyを持つ', () => {
  const adapter = loadAdapter();
  assert.equal(adapter.resolver.noSourceWarning.minAttempts, 5);
  assert.match(adapter.resolver.noSourceWarning.message, /seller HTML構造/);
});

test('Amazon: resolveSource — HTTP エラーなら throw', async () => {
  const fetchMock = async () => ({ ok: false, status: 503, text: async () => '' });
  const adapter = loadAdapter(fetchMock);
  await assert.rejects(
    () => adapter.resolver.resolveSource('B0XXXXXXXX'),
    (err) => { assert.ok(err && err.message && err.message.includes('503')); return true; },
  );
});

test('Amazon: resolveSource — ネットワークエラーなら throw', async () => {
  const fetchMock = async () => { throw new TypeError('Failed to fetch'); };
  const adapter = loadAdapter(fetchMock);
  await assert.rejects(
    () => adapter.resolver.resolveSource('B0XXXXXXXX'),
    (err) => { assert.ok(err && err.message); return true; },
  );
});

test('Amazon: resolveSource — sellerProfileTriggerId が無い場合は sourceId を名前として使う', async () => {
  // id="sellerProfileTriggerId" が無い HTML（sellerName が取れない）
  const html = `<html><body>${MERCHANT_INFO_OPEN}
    <a href='?seller=A3EMK34PT3V85P'>販売者</a>
  </div></body></html>`;
  const fetchMock = async () => ({ ok: true, text: async () => html });
  const adapter = loadAdapter(fetchMock);
  const result = await adapter.resolver.resolveSource('B0CT857V89');
  assert.equal(result.sourceId, 'A3EMK34PT3V85P');
  assert.equal(result.sourceName, 'A3EMK34PT3V85P');
});

test('Amazon: 販売者解決済みカードから出品者を登録するUI契約を持つ', () => {
  const adapter = loadAdapter();
  assert.equal(adapter.resolver.register.entityLabel, '出品者');
});
