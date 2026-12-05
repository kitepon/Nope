// YouTube アダプタ（src/adapters/youtube.js）のユニットテスト。
// getSource のロジックだけを vm でサンドボックス実行して検証する。
// 実ブラウザでのDOM適用・CB_SEARCH連結は実地確認で担保する。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';

const SRC = path.join(import.meta.dirname, '..', '..', 'src', 'adapters', 'youtube.js');

// scans: adapterがShorts解決後に呼ぶengine.scanの記録。queueは即時実行（間引きはCB_SEARCH側の責務）。
function loadAdapterContext({ fetch: fetchImpl, storage = makeStorage(), location = { pathname: '/results' }, consoleImpl = console } = {}) {
  let captured = null;
  const scans = [];
  const document = { location };
  const context = vm.createContext({
    console: consoleImpl,
    fetch: fetchImpl,
    document,
    CB_STORAGE: storage,
    CB_SEARCH: {
      init(opts) { captured = opts.adapter; return { start() {}, scan(root) { scans.push(root); } }; },
      createResolveQueue: ({ resolveStoreId }) => ({
        enqueue(itemId, onSettled) {
          resolveStoreId(itemId).then((source) => onSettled(source, null), (err) => onSettled(null, err));
        },
      }),
    },
  });
  vm.runInContext(readFileSync(SRC, 'utf8'), context);
  return { adapter: captured, scans, document };
}

function loadAdapter(options) {
  return loadAdapterContext(options).adapter;
}

function makeStorage(initialCache = {}) {
  const cache = { ...initialCache };
  return {
    cache,
    getCachedSource: async (siteKey, itemId) => cache[`${siteKey}:${itemId}`] ?? null,
    setCachedSource: async (siteKey, itemId, sourceId, sourceName) => {
      cache[`${siteKey}:${itemId}`] = sourceName ? { sourceId, sourceName } : sourceId;
    },
  };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

// handle形式 (/@handle) と UC形式 (/channel/UC...) の両パターンで querySelector を模倣する。
function makeCard({ handleHref, handleText, ucHref, ucText } = {}) {
  return {
    querySelector(selector) {
      if (selector === 'a[href*="/@"]') {
        if (!handleHref) return null;
        return {
          getAttribute: (attr) => attr === 'href' ? handleHref : null,
          textContent: handleText || '',
        };
      }
      if (selector === 'a[href*="/channel/"]') {
        if (!ucHref) return null;
        return {
          getAttribute: (attr) => attr === 'href' ? ucHref : null,
          textContent: ucText || '',
        };
      }
      return null;
    },
  };
}

test('YouTube: handle形式からsourceIdを取得できる', () => {
  const adapter = loadAdapter();
  const card = makeCard({ handleHref: '/@MagicClub686', handleText: 'Magic Club' });
  const result = adapter.resolver.getSource(card);
  assert.notEqual(result, null);
  assert.equal(result.sourceId, '@MagicClub686');
  assert.equal(result.sourceName, 'Magic Club');
});

test('YouTube: UC形式からsourceIdを取得できる', () => {
  const adapter = loadAdapter();
  const card = makeCard({ ucHref: '/channel/UCMJEnW8naproLde7E2GInhw', ucText: 'MELLOW SPOT' });
  const result = adapter.resolver.getSource(card);
  assert.notEqual(result, null);
  assert.equal(result.sourceId, 'UCMJEnW8naproLde7E2GInhw');
  assert.equal(result.sourceName, 'MELLOW SPOT');
});

test('YouTube: handle形式が優先される（両方あればhandle）', () => {
  const adapter = loadAdapter();
  // 同一カードにboth形式がある場合（実測では0件だが、ロジックの優先順を保証する）
  const card = makeCard({
    handleHref: '/@HandleChannel',
    handleText: 'Handle Channel',
    ucHref: '/channel/UCxxxxxx',
    ucText: 'UC Channel',
  });
  const result = adapter.resolver.getSource(card);
  assert.notEqual(result, null);
  assert.equal(result.sourceId, '@HandleChannel');
  assert.equal(result.sourceName, 'Handle Channel');
});

test('YouTube: チャンネルリンクが無ければnullを返す', () => {
  const adapter = loadAdapter();
  const card = makeCard({});
  const result = adapter.resolver.getSource(card);
  assert.equal(result, null);
});

test('YouTube: hrefが/@で始まらない場合はUCにフォールバック', () => {
  const adapter = loadAdapter();
  // querySelector は /@MagicClub686 を返すがhrefがマッチしない形式の場合
  const card = {
    querySelector(selector) {
      if (selector === 'a[href*="/@"]') {
        // href に /@ が含まれているが正規表現 /^\/@/ にはマッチしない（絶対URL形式）
        return {
          getAttribute: () => 'https://www.youtube.com/@MagicClub686',
          textContent: 'Magic Club',
        };
      }
      if (selector === 'a[href*="/channel/"]') {
        return {
          getAttribute: () => '/channel/UCMJEnW8naproLde7E2GInhw',
          textContent: 'MELLOW SPOT',
        };
      }
      return null;
    },
  };
  // 絶対URL形式は /^\/@/ にマッチしないのでUCへフォールバック
  const result = adapter.resolver.getSource(card);
  assert.notEqual(result, null);
  assert.equal(result.sourceId, 'UCMJEnW8naproLde7E2GInhw');
  assert.equal(result.sourceName, 'MELLOW SPOT');
});

test('YouTube: siteKeyが正しい', () => {
  const adapter = loadAdapter();
  assert.equal(adapter.siteKey, 'youtube');
});

test('YouTube: ホーム・検索面だけを対象とし視聴面を除外する', () => {
  const adapter = loadAdapter();

  assert.equal(adapter.isTargetPage({ pathname: '/' }), true);
  assert.equal(adapter.isTargetPage({ pathname: '/results' }), true);
  assert.equal(adapter.isTargetPage({ pathname: '/watch' }), false);
  assert.equal(adapter.isTargetPage({ pathname: '/shorts/example' }), false);
});

test('YouTube: matchesに www.youtube.com を含む', () => {
  const adapter = loadAdapter();
  assert.ok(adapter.matches.some((m) => m.includes('youtube.com')));
});

// room裁定2026-08-11・bell実測[86]: ホームの実カードはytd-video-rendererではなく
// ytd-rich-item-renderer（オーナーのログイン済みホームでytd-video-renderer=0件と判明・差し戻し）。
// 検索結果とホームを1つのadapterで拾うため両方を含む。
test('YouTube: cardSelectorは検索結果(ytd-video-renderer)とホーム(ytd-rich-item-renderer)の両方を含む', () => {
  const adapter = loadAdapter();
  assert.equal(adapter.cardSelector, 'ytd-video-renderer, ytd-rich-item-renderer, ytm-shorts-lockup-view-model');
});

test('YouTube: getWrapperはcardをそのまま返す', () => {
  const adapter = loadAdapter();
  const card = { tagName: 'YTD-VIDEO-RENDERER' };
  assert.equal(adapter.getWrapper(card), card);
});

test('YouTube: resolver.typeがdom_id', () => {
  const adapter = loadAdapter();
  assert.equal(adapter.resolver.type, 'dom_id');
});

// docs/design-youtube-surfaces.md §2/§4-A: handle→UC正規化。plan成功条件2「片方だけ再出現する
// 状態を許さない」をUC正本化で満たす（room裁定[45][47][48]）。
test('YouTube: canonicalizeはUC形式をfetchせずそのまま返す', async () => {
  let fetchCalled = false;
  const adapter = loadAdapter({ fetch: async () => { fetchCalled = true; } });
  const result = await adapter.resolver.canonicalize('UCMJEnW8naproLde7E2GInhw');
  assert.equal(result, 'UCMJEnW8naproLde7E2GInhw');
  assert.equal(fetchCalled, false);
});

test('YouTube: canonicalizeはhandle形式を実チャンネル応答のcanonical linkからUC IDへ解決する', async () => {
  const html = '<html><head><link rel="canonical" href="https://www.youtube.com/channel/UCLA_DiR1FfKNvjuUpBHmylQ"></head></html>';
  let requestedUrl = null;
  const adapter = loadAdapter({
    fetch: async (url) => {
      requestedUrl = url;
      return { ok: true, text: async () => html };
    },
  });
  const result = await adapter.resolver.canonicalize('@NASA');
  assert.equal(result, 'UCLA_DiR1FfKNvjuUpBHmylQ');
  assert.equal(requestedUrl, 'https://www.youtube.com/@NASA');
});

test('YouTube: canonicalizeはfetch失敗時にthrowする（部分登録へのフォールバック禁止）', async () => {
  const adapter = loadAdapter({ fetch: async () => { throw new Error('network down'); } });
  await assert.rejects(() => adapter.resolver.canonicalize('@NASA'), /fetchに失敗/);
});

test('YouTube: canonicalizeはHTTPエラー応答時にthrowする', async () => {
  const adapter = loadAdapter({ fetch: async () => ({ ok: false, status: 404, text: async () => '' }) });
  await assert.rejects(() => adapter.resolver.canonicalize('@NASA'), /HTTPエラー/);
});

test('YouTube: canonicalizeはcanonical linkが無い応答ではthrowする（表示名等への推測フォールバック禁止）', async () => {
  const adapter = loadAdapter({ fetch: async () => ({ ok: true, text: async () => '<html>no canonical here</html>' }) });
  await assert.rejects(() => adapter.resolver.canonicalize('@NASA'), /canonical linkが見つかりません/);
});

// room裁定[55][58]: UC起点のブロックでも逆方向（UC→handle）を解決してaliasを学習しないと、
// 同じチャンネルが後でhandle形式カードとして現れた時に「片方だけ再出現する」。
test('YouTube: findHandleAliasはUC IDから実チャンネル応答のcanonicalBaseUrlでhandleへ解決する', async () => {
  const html = '<html><body>...."canonicalBaseUrl":"/@NASA"....</body></html>';
  let requestedUrl = null;
  const adapter = loadAdapter({
    fetch: async (url) => {
      requestedUrl = url;
      return { ok: true, text: async () => html };
    },
  });
  const result = await adapter.resolver.findHandleAlias('UCLA_DiR1FfKNvjuUpBHmylQ');
  assert.equal(result, '@NASA');
  assert.equal(requestedUrl, 'https://www.youtube.com/channel/UCLA_DiR1FfKNvjuUpBHmylQ');
});

test('YouTube: findHandleAliasはfetch失敗時にthrowする（部分登録へのフォールバック禁止）', async () => {
  const adapter = loadAdapter({ fetch: async () => { throw new Error('network down'); } });
  await assert.rejects(() => adapter.resolver.findHandleAlias('UC1'), /fetchに失敗/);
});

test('YouTube: findHandleAliasはHTTPエラー応答時にthrowする', async () => {
  const adapter = loadAdapter({ fetch: async () => ({ ok: false, status: 404, text: async () => '' }) });
  await assert.rejects(() => adapter.resolver.findHandleAlias('UC1'), /HTTPエラー/);
});

test('YouTube: findHandleAliasはcanonicalBaseUrlが無い応答ではthrowする（handle不在と推測しない・bell裁定[58]）', async () => {
  const adapter = loadAdapter({ fetch: async () => ({ ok: true, text: async () => '<html>no canonicalBaseUrl here</html>' }) });
  await assert.rejects(() => adapter.resolver.findHandleAlias('UC1'), /canonicalBaseUrlが見つかりません/);
});

// room裁定2026-08-11・bell裁定[107]（オーナー実Chrome実測: カード内button挿入だとYouTubeの管理DOM
// 再描画でボタンごと消える。初期23個→再描画後0個）。カード内挿入用の`register.anchor(card)`方式は
// 廃止し、document.body直下の共有floating buttonへ配置する`register.mode === 'floating'`契約へ
// 置き換えた（実装はcontent-search.js側）。anchorフィールドが残っていないことを回帰確認する。
test('YouTube: register.mode は floating で、カード内挿入用のanchorは持たない（bell裁定[107]）', () => {
  const adapter = loadAdapter();
  assert.equal(adapter.resolver.register.mode, 'floating',
    'register.modeがfloatingでない（カード内挿入方式に戻っている）');
  assert.equal(adapter.resolver.register.anchor, undefined,
    'register.anchorが残っている（廃止したはずのカード内挿入方式の名残）');
});

test('YouTube: 登録UIの発信元種別はチャンネルのまま', () => {
  const adapter = loadAdapter();
  assert.equal(adapter.resolver.register.entityLabel, 'チャンネル');
});

// ---- Shorts（オーナー裁定 2026-12-05） ----
// live DOM（2026-12-05、ログアウト、検索「猫」とホーム）から縮約: Shortsカードは
// ytm-shorts-lockup-view-model で、リンクは /shorts/{videoId} の2本だけ（チャンネルリンク無し）。
//   <ytm-shorts-lockup-view-model class="shortsLockupViewModelHost">
//     <a href="/shorts/WugTJVFtJ9g" class="shortsLockupViewModelHostEndpoint reel-item-endpoint">…</a>
//     <h3><a href="/shorts/WugTJVFtJ9g" title="あくび中の猫に…">…</a></h3>
//   </ytm-shorts-lockup-view-model>
// 親: 検索は div.ytGridShelfViewModelGridShelfItem、ホームは ytd-rich-item-renderer。
function makeShortsCard(videoId, wrapperClass) {
  const wrapper = { className: wrapperClass };
  return {
    tagName: 'YTM-SHORTS-LOCKUP-VIEW-MODEL',
    wrapper,
    querySelector(selector) {
      if (selector === 'a[href^="/shorts/"]') {
        return videoId ? { getAttribute: (attr) => (attr === 'href' ? `/shorts/${videoId}` : null) } : null;
      }
      return null; // a[href*="/@"] / a[href*="/channel/"] は無い（実測）
    },
    closest(selector) {
      return selector === 'ytd-rich-item-renderer, .ytGridShelfViewModelGridShelfItem' ? wrapper : null;
    },
  };
}

// live oEmbed応答（2026-12-05、/oembed?format=json&url=https://www.youtube.com/shorts/WugTJVFtJ9g）から縮約。
const OEMBED_HANDLE = {
  title: 'あくび中の猫にイタズラ…',
  author_name: '毎日ねこちゃん動画🐱',
  author_url: 'https://www.youtube.com/@cutecat_catlovers_kitten',
  type: 'video',
};
// 日本語handleはDOMのhrefと同じpercent-encodingで返る（live: RVSelTEW3b0）。
const OEMBED_ENCODED_HANDLE = {
  author_name: '1分動物園',
  author_url: 'https://www.youtube.com/@1%E5%88%86%E5%8B%95%E7%89%A9%E5%9C%92-c4s',
};

function oembedFetch(body, calls = []) {
  return async (url) => {
    calls.push(url);
    return { ok: true, status: 200, json: async () => body };
  };
}

test('YouTube Shorts: SPA遷移イベントはyt-navigate-finish', () => {
  assert.equal(loadAdapter().navigationEvent, 'yt-navigate-finish');
});

test('YouTube Shorts: getWrapperは棚の1枠（検索grid item／ホームrich item）を返し、通常カードはcardのまま', () => {
  const adapter = loadAdapter();
  const shorts = makeShortsCard('WugTJVFtJ9g', 'ytGridShelfViewModelGridShelfItem');
  assert.equal(adapter.getWrapper(shorts), shorts.wrapper);
  const video = { tagName: 'YTD-RICH-ITEM-RENDERER', closest: () => { throw new Error('通常カードでclosestを呼ばない'); } };
  assert.equal(adapter.getWrapper(video), video);
});

test('YouTube Shorts: resolveShortsSourceは同一サイトのoEmbedからhandleと表示名を返す', async () => {
  const calls = [];
  const adapter = loadAdapter({ fetch: oembedFetch(OEMBED_HANDLE, calls) });
  const source = await adapter.resolver.resolveShortsSource('WugTJVFtJ9g');
  assert.equal(source.sourceId, '@cutecat_catlovers_kitten');
  assert.equal(source.sourceName, '毎日ねこちゃん動画🐱');
  assert.deepEqual(calls, ['https://www.youtube.com/oembed?format=json&url=https%3A%2F%2Fwww.youtube.com%2Fshorts%2FWugTJVFtJ9g']);
});

test('YouTube Shorts: percent-encodedのhandleはDOMのhrefと同じ形のまま返す', async () => {
  const adapter = loadAdapter({ fetch: oembedFetch(OEMBED_ENCODED_HANDLE) });
  const source = await adapter.resolver.resolveShortsSource('RVSelTEW3b0');
  assert.equal(source.sourceId, '@1%E5%88%86%E5%8B%95%E7%89%A9%E5%9C%92-c4s');
});

test('YouTube Shorts: author_urlがUC形式ならUC IDを返す', async () => {
  const adapter = loadAdapter({ fetch: oembedFetch({ author_name: 'MELLOW SPOT', author_url: 'https://www.youtube.com/channel/UCMJEnW8naproLde7E2GInhw' }) });
  const source = await adapter.resolver.resolveShortsSource('x');
  assert.equal(source.sourceId, 'UCMJEnW8naproLde7E2GInhw');
});

test('YouTube Shorts: チャンネルURLが読めない・HTTPエラー・通信失敗はthrowする（推測しない）', async () => {
  await assert.rejects(
    () => loadAdapter({ fetch: oembedFetch({ author_url: 'https://www.youtube.com/user/legacy' }) }).resolver.resolveShortsSource('x'),
    /チャンネルURLがありません/,
  );
  await assert.rejects(
    () => loadAdapter({ fetch: async () => ({ ok: false, status: 401 }) }).resolver.resolveShortsSource('x'),
    /HTTPエラー status=401/,
  );
  await assert.rejects(
    () => loadAdapter({ fetch: async () => { throw new Error('network down'); } }).resolver.resolveShortsSource('x'),
    /fetchに失敗/,
  );
});

test('YouTube Shorts: 未解決カードはnull、解決後にitemSourceCacheへ保存して再走査し、以後は解決済みsourceを返す', async () => {
  const calls = [];
  const storage = makeStorage();
  const { adapter, scans, document } = loadAdapterContext({ fetch: oembedFetch(OEMBED_HANDLE, calls), storage });
  const card = makeShortsCard('WugTJVFtJ9g', 'ytGridShelfViewModelGridShelfItem');

  assert.equal(adapter.resolver.getSource(card), null, '解決前は表示のまま（sourceなし）');
  assert.equal(adapter.resolver.getSource(makeShortsCard('WugTJVFtJ9g')), null, '同じvideoIdの別カードで再要求しない');
  await flush();

  assert.equal(calls.length, 1);
  assert.deepEqual(storage.cache['youtube:WugTJVFtJ9g'], { sourceId: '@cutecat_catlovers_kitten', sourceName: '毎日ねこちゃん動画🐱' });
  assert.deepEqual(scans, [document]);
  const source = adapter.resolver.getSource(card);
  assert.equal(source.sourceId, '@cutecat_catlovers_kitten');
  assert.equal(source.sourceName, '毎日ねこちゃん動画🐱');
});

test('YouTube Shorts: itemSourceCacheに解決済みなら通信しない', async () => {
  const calls = [];
  const storage = makeStorage({ 'youtube:WugTJVFtJ9g': { sourceId: '@cutecat_catlovers_kitten', sourceName: '毎日ねこちゃん動画🐱' } });
  const { adapter, scans } = loadAdapterContext({ fetch: oembedFetch(OEMBED_HANDLE, calls), storage });
  const card = makeShortsCard('WugTJVFtJ9g');

  assert.equal(adapter.resolver.getSource(card), null);
  await flush();
  assert.equal(calls.length, 0);
  assert.equal(scans.length, 1);
  assert.equal(adapter.resolver.getSource(card).sourceId, '@cutecat_catlovers_kitten');
});

test('YouTube Shorts: 解決失敗はwarnしてカードを表示のままにし、再試行しない', async () => {
  const calls = [];
  const warnings = [];
  const { adapter, scans } = loadAdapterContext({
    fetch: async (url) => { calls.push(url); return { ok: false, status: 404 }; },
    consoleImpl: { ...console, warn: (...args) => warnings.push(args) },
  });
  const card = makeShortsCard('gone');

  assert.equal(adapter.resolver.getSource(card), null);
  await flush();
  assert.equal(adapter.resolver.getSource(card), null);
  await flush();
  assert.equal(calls.length, 1);
  assert.equal(scans.length, 0);
  assert.equal(warnings.length, 1);
  assert.match(String(warnings[0][0]), /Shortsのチャンネル解決に失敗しました videoId=gone/);
});

test('YouTube Shorts: 解決完了時に対象外の面（/watch）へ移っていたら再走査しない', async () => {
  const location = { pathname: '/results' };
  const { adapter, scans } = loadAdapterContext({ fetch: oembedFetch(OEMBED_HANDLE), location });
  adapter.resolver.getSource(makeShortsCard('WugTJVFtJ9g'));
  location.pathname = '/watch';
  await flush();
  assert.equal(scans.length, 0);
});

test('YouTube Shorts: /shorts/リンクの無いShorts要素はnull（通信しない）', async () => {
  const calls = [];
  const adapter = loadAdapter({ fetch: oembedFetch(OEMBED_HANDLE, calls) });
  assert.equal(adapter.resolver.getSource(makeShortsCard(null)), null);
  await flush();
  assert.equal(calls.length, 0);
});
