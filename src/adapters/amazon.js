// Amazon.co.jp 検索結果アダプタ（パターンC: 非同期解決）。
// 根拠: docs/survey/ec-sites.md（nagi 実地調査 2026-08-11）・docs/design-site-adapter.md（tsumugi 設計）。
// カード div[data-component-type="s-search-result"] の data-asin から ASIN を取得し、
// 商品詳細ページ（https://www.amazon.co.jp/dp/{asin}）を fetch して
// sellerId と sellerName を解決する。
// 実測（sumire 2026-08-11）:
//   - 検索カードに販売者情報は無い（a[href*="/seller/"] が0件）
//   - 詳細ページの CSR DOM には a[href*="seller="] がある（JS レンダリング後）
//   - fetch() の静的 HTML にも seller 情報が埋め込まれている（SSR コンポーネント混在）:
//     * href 属性内に &amp;seller={sellerId}&amp; の形で含まれる
//     * id="sellerProfileTriggerId" の anchor テキストが sellerName
//   - 例: sellerId=A3EMK34PT3V85P, sellerName=HK-JIMI（ASIN B0CT857V89）
//   - CORS・bot対策なし（同一 www.amazon.co.jp オリジン内 fetch のため）

'use strict';

const AMAZON_ADAPTER = {
  siteKey: 'amazon',
  matches: ['*://www.amazon.co.jp/*'],
  isTargetPage: (pageLocation) => /^\/s(?:\/|$)/.test(pageLocation.pathname || ''),
  cardSelector: 'div[data-component-type="s-search-result"]',

  // カード自体が親 display:grid のグリッドアイテムなので card === wrapper。
  getWrapper: (card) => card,

  resolver: {
    type: 'async_resolve',

    /**
     * カードから ASIN を取得する。
     * @param {Element} card `div[data-component-type="s-search-result"]` 要素
     * @returns {string | null}
     */
    getItemId(card) {
      return card.getAttribute('data-asin') || null;
      // 実測例: 'B0CT857V89'
    },

    /**
     * 商品詳細ページを fetch して販売者 ID・名前を解決する。
     * seller不在（Amazon直販）はnull。fetch/HTTP失敗はthrow（静かなフォールバック禁止）。
     * @param {string} asin
     * @returns {Promise<{ sourceId: string, sourceName: string } | null>}
     */
    async resolveSource(asin) {
      const url = `https://www.amazon.co.jp/dp/${asin}`;
      let res;
      try {
        res = await fetch(url);
      } catch (err) {
        throw new Error(`amazon: fetch失敗 asin=${asin}: ${err && err.message}`);
      }
      if (!res.ok) {
        throw new Error(`amazon: HTTPエラー status=${res.status} asin=${asin}`);
      }
      const html = await res.text();

      // 表示中のオファーの「販売元」欄だけを見る。ページ内の他の seller= は中古・非セール価格など
      // 別オファーの出品者で、Amazon直販の商品でも現れる（実測 2026-12-05: B01N12G06K 等）。
      // 最初の odf-feature-text-desktop-merchant-info が buy box で初期表示される行の販売元。
      const start = html.indexOf('odf-feature-text-desktop-merchant-info');
      if (start < 0) {
        return null;
      }
      const end = html.indexOf('offer-display-feature-name=', start);
      const merchantInfo = html.slice(start, end < 0 ? undefined : end);

      // href 属性内に &amp;seller={id} の形で含まれる（SSR 確認済み）
      // &amp; は HTML エンティティとして埋め込まれているため ? や & ではなく &amp; でマッチ
      // 販売元が Amazon.co.jp 自身なら seller= リンクは無い
      const idMatch = merchantInfo.match(/(?:&amp;|[?&])seller=([A-Z0-9]+)/);
      if (!idMatch) {
        return null;
      }
      const sourceId = idMatch[1];

      // id="sellerProfileTriggerId" のアンカーテキストが sellerName
      const nameMatch = merchantInfo.match(/id=["']sellerProfileTriggerId["'][^>]*>([^<]+)</);
      const sourceName = nameMatch ? nameMatch[1].trim() : sourceId;

      return { sourceId, sourceName };
      // 実測例: { sourceId: 'A3EMK34PT3V85P', sourceName: 'HK-JIMI' }
    },

    // seller不在を個別warnにしない代わりに、1回の検索batchで5件以上すべてnullなら
    // SSR seller構造が変わった可能性を集約warnする。1件でも解決成功すれば構造は生きている。
    noSourceWarning: {
      minAttempts: 5,
      message: 'amazon: seller解決が全件0件です。seller HTML構造が変わった可能性があります',
    },
    register: { entityLabel: '出品者' },
  },
};

// ブラウザ環境で CB_SEARCH エンジンが読み込まれていれば自動起動する。
if (typeof CB_SEARCH !== 'undefined') {
  CB_SEARCH.init({ adapter: AMAZON_ADAPTER }).start();
}
