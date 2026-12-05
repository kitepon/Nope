# Nope architecture (current state, v2.0.2)

Canonical function diagram and data-flow diagram of the Chrome extension Nope as shipped in
`manifest.json` version 2.0.2. Every statement here is read from the code on `main`; file paths and
function names are given for each box and arrow. When code and this document disagree, the code wins and
this document must be fixed in the same diff as the code change.

Related design documents (historical intent, partly superseded, see §7):
[design-site-adapter.md](design-site-adapter.md), [design-youtube-surfaces.md](design-youtube-surfaces.md),
[adr/0001-ui-locale.md](adr/0001-ui-locale.md).

## 1. Overview: what runs where

Nope is a Manifest V3 extension with **no background service worker**, no build step and one API
permission (`storage`). Every runtime file is a plain script that publishes one global object
(`CB_*` or `*_ADAPTER`); files of one `content_scripts` entry share one isolated world, so load order in
`manifest.json` is the dependency order.

### 1-1. Execution contexts (`manifest.json`)

| # | Context | Matches | World / run_at | Scripts (load order) | Engine started by |
|---|---|---|---|---|---|
| 1 | AliExpress mtop relay | `*://*.aliexpress.com/*` | **MAIN**, `document_start` | `src/mtop-main-relay.js` | IIFE adds a `document` listener |
| 2 | AliExpress | `*://*.aliexpress.com/*` | isolated, `document_idle` | `md5.js`, `storage.js`, `i18n.js`, `mtop.js`, `content-item.js`, `content-search.js`, `content-aliexpress-init.js` | `CB_ITEM.init()` (bottom of `content-item.js`; returns at once unless `isProductPage(location)`: path `/item/...`) and `CB_SEARCH.init().start()` (`content-aliexpress-init.js`, built-in `ALIEXPRESS_ADAPTER`) |
| 3 | Rakuten Ichiba | `*://search.rakuten.co.jp/*` | isolated, idle | `storage.js`, `i18n.js`, `content-search.js`, `adapters/rakuten.js` | `CB_SEARCH.init({adapter: RAKUTEN_ADAPTER}).start()` |
| 4 | Yahoo! Shopping | `*://shopping.yahoo.co.jp/*` | isolated, idle | `storage.js`, `i18n.js`, `content-search.js`, `adapters/yahoo_shopping.js` | `CB_SEARCH.init({adapter: YAHOO_SHOPPING_ADAPTER}).start()` |
| 5 | YouTube | `*://www.youtube.com/*` | isolated, idle | `storage.js`, `i18n.js`, `content-search.js`, `adapters/youtube.js` | `CB_SEARCH.init({adapter: YOUTUBE_ADAPTER}).start()`; the same file wires its Shorts resolver to `CB_SEARCH.createResolveQueue` and the engine's `scan` |
| 6 | Yahoo Auctions | `*://auctions.yahoo.co.jp/*` | isolated, idle | `storage.js`, `i18n.js`, `content-search.js`, `adapters/yahoo_auction.js` | `CB_SEARCH.init({adapter: YAHOO_AUCTIONS_ADAPTER}).start()` |
| 7 | Amazon.co.jp | `*://www.amazon.co.jp/*` | isolated, idle | `storage.js`, `i18n.js`, `content-search.js`, `adapters/amazon.js` | `CB_SEARCH.init({adapter: AMAZON_ADAPTER}).start()` |
| 8 | Yahoo News | `*://news.yahoo.co.jp/*` | isolated, idle | `storage.js`, `i18n.js`, `keyword-filter.js`, `content-name.js`, `adapters/yahoo_news.js` | `CB_NAME.init({adapter: CB_ADAPTER_YAHOO_NEWS}).start()` |
| 9 | Yahoo! JAPAN top | `*://www.yahoo.co.jp/*` | isolated, idle | `storage.js`, `i18n.js`, `keyword-filter.js`, `content-name.js`, `adapters/yahoo_japan.js` | `CB_NAME.init({adapter: CB_ADAPTER_YAHOO_JAPAN}).start()` |
| 10 | Popup | toolbar `action.default_popup` | extension page | `popup/popup.html` loads `src/storage.js`, `src/i18n.js`, `popup/popup.js` | `CB_POPUP.init()` |

Other manifest facts: `web_accessible_resources` exposes only `assets/mascot-blocked.png` and
`assets/mascot-blocked-hover.png` to the eight host patterns above (used by the placeholder via
`chrome.runtime.getURL`). `_locales/{en,ja}/messages.json` hold only `extName`, `extDescription`,
`extTitle` for Chrome and the Web Store; all in-page and popup strings come from `CB_I18N` (`src/i18n.js`).

### 1-2. File to role

| File | Global | Role |
|---|---|---|
| `src/storage.js` | `CB_STORAGE` | Only reader/writer of `chrome.storage.sync` and `chrome.storage.local`; change subscriptions |
| `src/i18n.js` | `CB_I18N` | en/ja message catalog, locale selection (`chrome.i18n.getUILanguage()` → `navigator.language` → `en`), `t()`, `entity()`, `applyDocument()` |
| `src/content-search.js` | `CB_SEARCH` | Engine for pattern A (`dom_id`) and pattern C (`async_resolve`) adapters; also defines the built-in `ALIEXPRESS_ADAPTER` |
| `src/content-name.js` | `CB_NAME` | Engine for pattern B (`dom_name`) adapters: name-only source block + keyword block |
| `src/keyword-filter.js` | `CB_KEYWORD_FILTER` | `normalize` (NFKC + lower case) and `matchesAny` (substring, OR) |
| `src/content-item.js` | `CB_ITEM` | AliExpress product-page (`/item/...` only) store block button (reads `a[href*="/store/"]`); label follows `onBlockedSourcesChanged('aliexpress')` |
| `src/content-aliexpress-init.js` | none | Starts `CB_SEARCH` with its default (AliExpress) adapter |
| `src/mtop.js` | `CB_MTOP` | AliExpress productId → storeId through the mtop API, signs with `CB_MD5`, caches through `CB_STORAGE` |
| `src/mtop-main-relay.js` | none (IIFE) | MAIN-world JSONP executor for `CB_MTOP` (isolated-world script tags do not execute in MAIN) |
| `src/md5.js` | `CB_MD5` | Self-contained MD5 for the mtop signature (SubtleCrypto has no MD5) |
| `src/adapters/rakuten.js` | `RAKUTEN_ADAPTER` | Pattern A adapter, starts `CB_SEARCH` |
| `src/adapters/yahoo_shopping.js` | `YAHOO_SHOPPING_ADAPTER` | Pattern A adapter, starts `CB_SEARCH` |
| `src/adapters/youtube.js` | `YOUTUBE_ADAPTER` | Pattern A adapter with handle ↔ UC canonicalization and floating button; resolves Shorts cards (no channel link) through oEmbed + `itemSourceCache`; starts `CB_SEARCH` |
| `src/adapters/amazon.js` | `AMAZON_ADAPTER` | Pattern C adapter (fetch `/dp/{asin}`), starts `CB_SEARCH` |
| `src/adapters/yahoo_auction.js` | `YAHOO_AUCTIONS_ADAPTER` | Pattern C adapter (fetch `/jp/auction/{id}`), starts `CB_SEARCH` |
| `src/adapters/yahoo_news.js` | `CB_ADAPTER_YAHOO_NEWS` | Pattern B adapter with `getTitle`, starts `CB_NAME` |
| `src/adapters/yahoo_japan.js` | `CB_ADAPTER_YAHOO_JAPAN` | Pattern B adapter with `getTitle`, starts `CB_NAME` |
| `popup/popup.html` | n/a | Popup markup: display-mode radios, blocked list, keyword form (site select limited to `yahoo_news`, `yahoo_japan`), clear-cache button, kitepon.dev footer link |
| `popup/popup.js` | `CB_POPUP` | Popup logic over `CB_STORAGE`; re-renders on storage changes while open (`followStorageChanges`) |
| `popup/popup.css` | n/a | Popup styles |
| `scripts/pack.mjs` | n/a (dev) | Deletes and rebuilds `dist/nope-v<version>-unpacked/`, then zips it to `dist/nope-v<version>.zip`; ships `manifest.json`, `_locales`, `src`, `popup`, `icons`, the two mascot PNGs |
| `scripts/render-en-store-assets.py` | n/a (dev) | Renders English Chrome Web Store images into `assets/store/en/` from the existing captures (Pillow) |

## 2. Function diagram

### 2-1. Module dependency (who calls whom)

```text
manifest content_scripts                                   popup/popup.html
        |                                                         |
        v                                                         v
 adapters/*.js ----init({adapter}).start()----> CB_SEARCH    CB_POPUP (popup.js)
 (rakuten, yahoo_shopping, youtube,             (content-search.js)   |
  amazon, yahoo_auction)                          |  |  |  |           |
 content-aliexpress-init.js --init().start()----> |  |  |  |           |
                                                  |  |  |  +--> CB_I18N (i18n.js) <--+--- CB_NAME, CB_ITEM
                                                  |  |  +-----> CB_STORAGE (storage.js) <-- CB_POPUP, CB_NAME, CB_ITEM, CB_MTOP
                                                  |  +-- AliExpress only --> CB_MTOP.resolveStoreId (mtop.js)
                                                  |                            |-> CB_MD5.md5 (md5.js)
                                                  |                            |-> CustomEvent 'cb-mtop-request'
                                                  |                            |     -> mtop-main-relay.js (MAIN world)
                                                  |                            |     <- CustomEvent 'cb-mtop-response'
                                                  +-- adapter.resolver.* (getSource / getItemId / resolveSource /
                                                      canonicalize / findHandleAlias / register.anchor)
 adapters/yahoo_news.js, yahoo_japan.js --init({adapter}).start()--> CB_NAME (content-name.js)
                                                                       +-> CB_KEYWORD_FILTER.matchesAny
 content-item.js: CB_ITEM.init() (self-start) -> CB_STORAGE, CB_I18N
```

### 2-2. Public surface per module

| Module | Exposes | Main callers |
|---|---|---|
| `CB_STORAGE` (`src/storage.js`) | `getBlockedSources`, `addBlockedSource`, `removeBlockedSource`, `getAllBlockedSources`, `getCachedSource`, `setCachedSource`, `clearCache`, `onBlockedSourcesChanged`, `onAllBlockedSourcesChanged`, `getSourceAliases`, `setSourceAlias`, `onSourceAliasesChanged`, `getBlockedKeywords`, `addBlockedKeyword`, `removeBlockedKeyword`, `onBlockedKeywordsChanged`, `getDisplayMode`, `setDisplayMode`, `onDisplayModeChanged` | `CB_SEARCH`, `CB_NAME`, `CB_ITEM`, `CB_MTOP`, `CB_POPUP` |
| `CB_I18N` (`src/i18n.js`) | `DEFAULT_LOCALE`, `SUPPORTED`, `MESSAGES`, `ENTITY_KEYS`, `selectLocale`, `detectLanguage`, `setLocale`, `t`, `entity`, `getLocale`, `localeTag`, `dateLocale`, `applyDocument` | all UI code |
| `CB_SEARCH` (`src/content-search.js`) | `extractProductId`, `findWrapper`, `applyVisibility`, `createResolveQueue`, `isAliExpressSearchPage`, `init(deps) → {start, scan}` | adapters A/C, `content-aliexpress-init.js` |
| `CB_NAME` (`src/content-name.js`) | `applyVisibility`, `init(deps) → {start, scan}` | `yahoo_news.js`, `yahoo_japan.js` |
| `CB_KEYWORD_FILTER` (`src/keyword-filter.js`) | `normalize`, `matchesAny` | `CB_NAME.findMatchingKeyword` |
| `CB_ITEM` (`src/content-item.js`) | `extractStoreId`, `extractStoreName`, `findStoreLink`, `createButton`, `isProductPage`, `init` | self (`CB_ITEM.init()` at file end) |
| `CB_MTOP` (`src/mtop.js`) | `readToken`, `buildData`, `buildUrl`, `parseJsonp`, `extractStoreId`, `isTokenError`, `fetchViaJsonp`, `resolveStoreId` | `CB_SEARCH.init` (AliExpress branch of `resolveSource`) |
| `src/mtop-main-relay.js` | listener on `cb-mtop-request`, emits `cb-mtop-response` | `CB_MTOP.fetchViaJsonp` |
| `CB_MD5` (`src/md5.js`) | `md5` | `CB_MTOP.buildUrl` |
| `CB_POPUP` (`popup/popup.js`) | `siteLabel`, `formatDate`, `sortEntries`, `renderSiteGroup`, `renderSourceRow`, `renderBlockedList`, `renderKeywordList`, `bindDisplayModeControl`, `followStorageChanges`, `init` | self (`CB_POPUP.init()` at file end) |

### 2-3. Engine internals

`CB_SEARCH.init(deps)` (`src/content-search.js`), `deps = {document?, storage?, mtop?, adapter?}`;
throws when `resolver.type` is not `dom_id` or `async_resolve`.

| Step | Function | Notes |
|---|---|---|
| Start gate | `start()`, `isOnTargetPage()` | If `adapter.isTargetPage(doc.location)` is false, returns without reading storage or observing. With `adapter.navigationEvent` (YouTube: `yt-navigate-finish` on `document`) the check is repeated on every SPA navigation: first arrival on a target page runs `activate()` once, later arrivals rescan; leaving hides the floating button. The MutationObserver scans only while on a target page |
| Initial state | `activate()` | `getBlockedSources(siteKey)`, `getDisplayMode()`, `getSourceAliases(siteKey)` (only if `resolver.canonicalize`) |
| Scan | `scan(root)` | `querySelectorAll(cardSelector)` → `handleDirectCard` (`dom_id`) or `handleAsyncCard` (`async_resolve`). Zero cards is not warned |
| Pattern A | `handleDirectCard` → `applyDirectCard` | `resolver.getSource(card)`; stores `{rawSourceId, sourceId: knownCanonicalId(raw), sourceName, wrapper}` in `directCardInfo`; re-reads a card when raw id, name or wrapper changed (YouTube reuses card elements) |
| Pattern C | `handleAsyncCard` → `applyKnown` | `resolver.getItemId(card)`; groups cards by item id (`asyncCardsByItemId`); one resolution per item id per page load (`asyncStartedItemIds`) |
| Resolve queue | `createResolveQueue` | 2 concurrent, 300 ms between starts; `onIdle` → `warnIfAllSourcesMissing` (`resolver.noSourceWarning`) |
| Hide | `applyVisibility(wrapper, blocked, {mode, storeName, onUnblock})` | `placeholder`: hide children, pin measured height, append `.cb-blocked-placeholder` (`buildPlaceholderElement`: 120 px mascot linking to kitepon.dev, "BLOCKED", source name, Unblock button). `collapse`: `wrapper.style.display = 'none'` |
| In-card button | `applyRegisterButton` / `ensureRegisterButton` / `ensureResolutionErrorBadge` | Only if `resolver.register` and `register.mode !== 'floating'`; hover/focus toggle `.cb-search-register-button` placed on `register.anchor(wrapper) || wrapper`; shown only on unblocked cards |
| Floating button | `applyFloatingRegisterButton`, `showFloatingButtonForCard`, `evaluateFloatingPointerHover`, `resolveFloatingClickTarget`, `handleFloatingButtonClick` | Only if `register.mode === 'floating'` (YouTube). One `position:fixed` button under `document.body`; document `pointermove` geometry decides the hovered card; click re-identifies the card via `elementsFromPoint` and re-runs `getSource` (`refreshBeforeToggle`) |
| Canonical ids | `knownCanonicalId`, `resolveAliasOnDemand` | Only if `resolver.canonicalize` (YouTube). Scan uses known aliases only; network only on block click |

`CB_NAME.init(deps)` (`src/content-name.js`), `deps = {document?, storage?, keywordFilter?, adapter}`:
`start()` loads `getBlockedSources`, `getBlockedKeywords`, `getDisplayMode` in parallel, then `scan` →
`processCard` (once per card element, `processedCards`) → `applyCardVisibility`. Reason priority:
source name blocked → `{type:'source'}`, else first matching keyword on `adapter.getTitle(card)` →
`{type:'keyword'}`. Placeholder is a 64 px mascot row with "Source: x" or "Keyword: x" and the matching
unblock button (`buildOptions.onUnblock` removes the source or the keyword and shows a toast). Every
unblocked card gets the hover/focus `.cb-source-block-button` (`ensureSourceButton`), which stores
`addBlockedSource(siteKey, sourceName, sourceName, true)` (name-only).

### 2-4. Adapter contract as implemented

| Field | Used by | Meaning |
|---|---|---|
| `siteKey` | both engines | Key under `blockedSources`, `blockedKeywords`, `sourceAliases`, prefix of `itemSourceCache` keys |
| `matches` | nobody at runtime | Documentation copy of the manifest match (absent on `ALIEXPRESS_ADAPTER`) |
| `cardSelector` | both | Card elements, scanned on every mutation |
| `isTargetPage(location)` | `CB_SEARCH.start` only | Optional start gate (also checked by the MutationObserver callback) |
| `navigationEvent` | `CB_SEARCH.start` only | Optional `document` event name after which `isTargetPage` is re-checked (YouTube `yt-navigate-finish`) |
| `getWrapper(card)` | both | Element that is hidden / replaced; `null` skips the card |
| `getTitle(card)` | `CB_NAME` only | Text matched against keywords |
| `resolver.type` | both | `dom_id` (A) or `async_resolve` (C) for `CB_SEARCH`; `dom_name` (B) for `CB_NAME` (not validated there) |
| `resolver.getSource(card)` | A, B | A: `{sourceId, sourceName} \| null`; B: `{sourceName} \| null` |
| `resolver.getItemId(card)` | C | Item id or `null` (card skipped) |
| `resolver.resolveSource(itemId)` | C | `Promise<{sourceId, sourceName} \| null>`; `null` = item has no source (normal); throw = failure. If absent, `CB_SEARCH` uses `CB_MTOP.resolveStoreId` (AliExpress) |
| `resolver.noSourceWarning` | C | `{minAttempts, message}`: one `console.warn` when the queue goes idle with ≥ `minAttempts` nulls and zero successes |
| `resolver.canonicalize(rawId)` | A | Raw id → canonical id (network); enables alias handling |
| `resolver.findHandleAlias(canonicalId)` | A | Canonical id → raw alias (network); called by `resolveAliasOnDemand` for UC cards |
| `resolver.resolveShortsSource(videoId)` | YouTube adapter itself | Shorts video id → `{sourceId: '@handle' \| 'UC…', sourceName}` (network); not called by the engine |
| `resolver.register` | A, C | Opt-in block button: `{entityLabel, mode?, anchor?}`. `entityLabel` picks the button noun via `CB_I18N.entity`; `mode: 'floating'` selects the shared floating button; `anchor(wrapper)` picks the button host |

### 2-5. Adapters

| Adapter (file) | siteKey | Pattern | isTargetPage | cardSelector | Item id | Source id / name | In-page block button |
|---|---|---|---|---|---|---|---|
| `ALIEXPRESS_ADAPTER` (`src/content-search.js`) | `aliexpress` | C (`CB_MTOP`) | `isAliExpressSearchPage`: path `/w` or `/w/...` | `a.search-card-item` (wrapper: `findWrapper` → `[class*="search-item-card-wrapper"]` → `.card-out-wrapper` → parent) | `extractProductId(href)`: `/item/(\d+)\.html`, else the first id of the `productIds` query (`/ssr/…?productIds=<id>[:<sku>]` promo links, 26 of 60 cards on 2026-12-05) | `CB_MTOP.resolveStoreId` → `data.result.SHOP_CARD_PC.sellerInfo.storeNum`; name `''` | None on search cards (§5). Product page (`/item/...` only): `CB_ITEM` button after the first `a[href*="/store/"]` (id `/store/(\d+)`, name = link text minus leading `販売者`) |
| `RAKUTEN_ADAPTER` (`src/adapters/rakuten.js`) | `rakuten` | A | none (all `search.rakuten.co.jp` pages) | `.dui-card` (wrapper = card) | n/a | id = `data-shop-id`; name = `.content.merchant` text or id | Yes, in-card, entity `ショップ` |
| `YAHOO_SHOPPING_ADAPTER` (`src/adapters/yahoo_shopping.js`) | `yahoo_shopping` | A | path `/search` | `div[class*="SearchResult_SearchResult__"] > div[class^="SearchResult_SearchResultItem__"]` | n/a | id = first segment of the first `a[href^="https://store.shopping.yahoo.co.jp/"]`; name = text of the link whose pathname is `/{id}/`, else id; ad cards without such a link → `null` | Yes, in-card, entity `ショップ` |
| `YOUTUBE_ADAPTER` (`src/adapters/youtube.js`) | `youtube` | A + canonicalize | path `/` or `/results`, re-checked on `yt-navigate-finish` | `ytd-video-renderer, ytd-rich-item-renderer, ytm-shorts-lockup-view-model` (wrapper = card; Shorts: closest `ytd-rich-item-renderer` (Home) or `.ytGridShelfViewModelGridShelfItem` (search shelf)) | Shorts only: video id from `a[href^="/shorts/"]` | raw id = `@handle` from first `a[href*="/@"]`, else `UC…` from `a[href*="/channel/"]`; name = link text. Shorts: `@handle` (or `UC…`) and name from oEmbed `author_url` / `author_name`, `null` until resolved. Canonical id = UC (`canonicalize` / `findHandleAlias`) | Yes, **floating**, entity `チャンネル` |
| `AMAZON_ADAPTER` (`src/adapters/amazon.js`) | `amazon` | C | path `/s` | `div[data-component-type="s-search-result"]` (wrapper = card) | `data-asin` | fetch `/dp/{asin}`; only the shown offer's merchant-info block is read (from the first `odf-feature-text-desktop-merchant-info` up to the next `offer-display-feature-name=`; other offers' `seller=` links, e.g. used or non-sale rows, are ignored); id = first `seller=([A-Z0-9]+)` after `&amp;`, `?` or `&` in that block; name = `#sellerProfileTriggerId` text in that block, else id; no block or no `seller=` in it → `null` (sold by Amazon itself, or no shown offer). `noSourceWarning` min 5 | Yes, in-card, entity `出品者` |
| `YAHOO_AUCTIONS_ADAPTER` (`src/adapters/yahoo_auction.js`) | `yahoo_auctions` | C | none (all `auctions.yahoo.co.jp` pages) | `#searchItems li:has(a[href*="/jp/auction/"])` (wrapper = card; the scope skips the "あなたのお探しの製品はこちらですか？" list outside `#searchItems`) | `/jp/auction/([A-Za-z0-9]+)` from the first `a[href*="/jp/auction/"]` (e.g. `w1254932197`, `1251781781`) | fetch `/jp/auction/{id}`; id = first `/seller/([^"'?/\s]+)`; name = text of the first `href="…/seller/…"` anchor, else id; no match → throw | Yes, in-card, entity `出品者` |
| `CB_ADAPTER_YAHOO_NEWS` (`src/adapters/yahoo_news.js`) | `yahoo_news` | B | n/a (`CB_NAME`) | `ul.newsFeed_list > li` | n/a | name = `time.previousElementSibling` text; title = `a[href*="/articles/"]` text minus publisher and time | Yes, `CB_NAME` in-card `🚫 Block this source` (name-only) |
| `CB_ADAPTER_YAHOO_JAPAN` (`src/adapters/yahoo_japan.js`) | `yahoo_japan` | B | n/a (`CB_NAME`) | `article:has(cite):not(:has(article))` | n/a | name = `cite` text; title = `h1` text | Yes, same as Yahoo News |

## 3. Data-flow diagram

### 3-1. Pattern C (AliExpress, Amazon, Yahoo Auctions)

```text
DOM card (cardSelector)
  -> resolver.getItemId(card) / extractProductId(href)        [null -> card ignored, stays visible]
  -> asyncCardsByItemId[itemId] += card                       (handleAsyncCard)
  -> already resolved this page?  yes -> applyKnown(itemId)
  -> CB_STORAGE.getCachedSource(siteKey, itemId)              chrome.storage.local itemSourceCache["siteKey:itemId"]
       hit (string, or object with sourceName, or adapter without register) -> applyKnown
       miss / ID-only string for an adapter with register -> queue.enqueue (2 parallel, 300 ms)
  -> resolveSource(itemId)
       AliExpress: CB_MTOP.resolveStoreId -> cache check -> fetchViaJsonp
                     -> CustomEvent cb-mtop-request -> mtop-main-relay.js appends <script src=acs.aliexpress.com/...>
                     -> window[mtopjsonp<t>](data) -> CustomEvent cb-mtop-response
                     -> TOKEN_EXPIRED/TOKEN_EMPTY: retry once -> extractStoreId
                     -> setCachedSource('aliexpress', id, storeId)        (string value)
       Amazon / Yahoo Auctions: adapter.resolveSource (fetch same-origin HTML, regex)
                     -> engine setCachedSource(siteKey, id, sourceId, sourceName)   ({sourceId, sourceName})
       null  -> noSourceCount++ (card stays visible)
       throw -> console.warn, card stays visible, no retry until reload
  -> sourceIdByItemId / sourceNameByItemId -> applyKnown(itemId)
  -> for every card of that item: isBlocked(sourceId) = !!blockedSources[sourceId]
       -> applyVisibility(wrapper, blocked, {mode: displayMode, storeName, onUnblock})
       -> applyRegisterButton(...)  if resolver.register (Amazon, Yahoo Auctions)
```

### 3-2. Pattern A (Rakuten, Yahoo! Shopping, YouTube)

```text
DOM card -> resolver.getSource(card) -> {sourceId(raw), sourceName}   [null -> previous state undone, card visible]
  -> knownCanonicalId(raw): no canonicalize -> raw
                            YouTube: 'UC…' -> itself; '@handle' -> sourceAliases[handle] or null ("unconfirmed")
  -> directCardInfo[card] -> applyDirectCard(card)
  -> blocked = sourceId !== null && !!blockedSources[sourceId]
  -> applyVisibility(...) ; register button (in-card, or floating for YouTube)
YouTube Shorts card (no channel link; getSource returns null until resolved, card visible):
  -> video id from a[href^="/shorts/"], once per video id per page (failures not retried until reload)
  -> CB_STORAGE.getCachedSource('youtube', videoId)          itemSourceCache["youtube:videoId"]
  -> miss: createResolveQueue (2 parallel, 300 ms) -> resolveShortsSource:
       fetch www.youtube.com/oembed?format=json&url=https://www.youtube.com/shorts/{videoId}
       author_url '/@handle' (percent-encoded like DOM hrefs) or '/channel/UC…' -> {sourceId, sourceName: author_name}
     -> setCachedSource('youtube', videoId, sourceId, sourceName)
  -> engine.scan(document) if still on a target page -> getSource now returns {sourceId, sourceName} -> same path as above
Block click (button):
  -> getBlockedSources(siteKey); already blocked -> removeBlockedSource
  -> else resolveBeforeToggle (YouTube only, resolveAliasOnDemand):
       '@handle' unknown -> canonicalize: fetch www.youtube.com/@handle, <link rel="canonical" …/channel/UC…>
       'UC…' without known handle -> findHandleAlias: fetch www.youtube.com/channel/UC…, "canonicalBaseUrl":"/@…"
       -> setSourceAlias(siteKey, handle, UC)   chrome.storage.sync sourceAliases
       failure -> nothing stored, card switches to resolutionFailed (error badge / disabled floating button)
  -> addBlockedSource(siteKey, canonicalId, sourceName)
  -> onToggled: re-read blockedSources, re-apply this card (other tabs/cards via storage.onChanged)
```

### 3-3. Pattern B (Yahoo News, Yahoo! JAPAN)

```text
DOM card -> resolver.getSource(card) -> {sourceName}      [processed once per element]
  -> blockedSources[sourceName]?  -> reason {type:'source'}
  -> else keywordFilter.matchesAny(getTitle(card), [kw]) for kw in blockedKeywords -> reason {type:'keyword'}
  -> applyVisibility(wrapper, !!reason, {mode, reason, onUnblock})
  -> applySourceButton: unblocked card gets hover button -> addBlockedSource(siteKey, name, name, nameOnly=true)
```

### 3-4. Storage keys and shapes

All access goes through `CB_STORAGE` (`src/storage.js`). Writes are read-modify-write of the whole key.

| Area | Key | Shape | Writers | Readers / subscribers |
|---|---|---|---|---|
| sync | `blockedSources` | `{ [siteKey]: { [sourceId]: { name: string, addedAt: epochMs, nameOnly?: true } } }`. sourceId = store/shop/seller id, YouTube UC id, or display name for pattern B | `addBlockedSource` / `removeBlockedSource` from `CB_SEARCH` buttons and placeholder, `CB_NAME` buttons and placeholder, `CB_ITEM` button, popup Remove | `getBlockedSources`, `getAllBlockedSources` (popup), `onBlockedSourcesChanged(siteKey)` (fires only when that site's entry changes; engines, `CB_ITEM`), `onAllBlockedSourcesChanged` (any site; popup) |
| sync | `blockedKeywords` | `{ [siteKey]: string[] }` raw trimmed strings, de-duplicated on add | popup form (`addBlockedKeyword`), popup Remove and `CB_NAME` placeholder (`removeBlockedKeyword`) | `CB_NAME`, popup (one subscription per keyword-site option, re-renders the selected one), `onBlockedKeywordsChanged(siteKey)` |
| sync | `displayMode` | `'placeholder'` (default) \| `'collapse'`; unknown values fall back to `'placeholder'` with `console.warn` (`normalizeDisplayMode`) | popup radios (`setDisplayMode`) | both engines and popup radios, `onDisplayModeChanged` |
| sync | `sourceAliases` | `{ [siteKey]: { [rawId]: canonicalId } }`; today only `youtube: { '@handle': 'UC…' }` | `CB_SEARCH.resolveAliasOnDemand` (`setSourceAlias`) | `CB_SEARCH` (`getSourceAliases`, `onSourceAliasesChanged`). Not shown or cleared by the popup: it is block state, not a cache. `@handle` cards are matched to UC blocks only through it and scans never re-resolve, so clearing it would show blocked channels again |
| local | `itemSourceCache` | `{ "siteKey:itemId": sourceId \| {sourceId, sourceName} }`. AliExpress writes strings; Amazon, Yahoo Auctions and YouTube Shorts (`youtube:{videoId}` → raw `@handle`/`UC…` id) write objects | `CB_MTOP.resolveStoreId`, `CB_SEARCH` async `resolveSource` wrapper, `youtube.js` Shorts resolver | `CB_SEARCH.handleAsyncCard`, `CB_MTOP.resolveStoreId`. Removed by popup "Clear cache" (`clearCache`) |

`itemSourceCache` has **no TTL**. It is capped at 5000 entries (`CACHE_LIMIT`); on overflow the oldest
inserted keys are dropped (`setCachedSource`). Negative results (`null`, errors) are never cached.

### 3-5. Live re-apply and page dynamics

```text
popup radio / Remove / keyword form, page block buttons and placeholders, other devices (sync)
  -> CB_STORAGE.set* -> chrome.storage.sync
  -> chrome.storage.onChanged (every tab's content scripts and an open popup)
       CB_SEARCH: onBlockedSourcesChanged -> applyKnown(all items) + applyDirectCard(all cards)
                  onDisplayModeChanged    -> same
                  onSourceAliasesChanged  -> cards with sourceId null get the newly known UC id
       CB_NAME:   onBlockedSourcesChanged / onBlockedKeywordsChanged / onDisplayModeChanged
                  -> applyCardVisibility(all processed cards)
       CB_ITEM:   onBlockedSourcesChanged('aliexpress') -> refresh button label
       popup:     onAllBlockedSourcesChanged -> renderBlockedList
                  onBlockedKeywordsChanged(each keyword site) -> renderKeywordList (selected site only)
                  onDisplayModeChanged -> radio checked
```

- **DOM growth / SPA re-render**: both engines run `MutationObserver(() => scan(doc))` on `document.body`
  (`childList`, `subtree`), without debounce. Infinite scroll and re-rendered cards are picked up by the
  next scan. `CB_ITEM` (product pages only) observes until its button is injected, then disconnects.
  `/results` keeps scanning after SPA navigation to other paths.
- **SPA navigation**: only adapters with `navigationEvent` (YouTube: `yt-navigate-finish`) are followed.
  A YouTube tab first loaded on `/watch` or `/shorts/…` starts the engine when it navigates to `/` or
  `/results`; on other paths the observer does not scan and Shorts resolution does not rescan. Other
- **YouTube floating button**: repositioned on window `scroll` (capture) and `resize`; hidden when its
  card is disconnected or off screen (`isFloatingTargetVisible`); disconnected cards are pruned on each scan.

### 3-6. Network requests made by the extension

| Request | Host | Trigger | Code |
|---|---|---|---|
| JSONP `GET /h5/mtop.aliexpress.pdp.pc.query/1.0/?jsv=2.5.1&appKey=12574478&t=…&sign=md5(token&t&appKey&data)&api=…&type=originaljsonp&v=1.0&timeout=15000&dataType=originaljsonp&callback=mtopjsonp<t>&data={"productId":"…"}` (a `<script>` element in the MAIN world, page cookies) | `acs.aliexpress.com` | Each uncached AliExpress search card, automatically on view | `CB_MTOP.buildUrl`, `fetchViaJsonp`, `mtop-main-relay.js` |
| `fetch GET /dp/{asin}` | `www.amazon.co.jp` | Each uncached Amazon search card, automatically on view | `AMAZON_ADAPTER.resolver.resolveSource` |
| `fetch GET /jp/auction/{auctionId}` | `auctions.yahoo.co.jp` | Each uncached Yahoo Auctions card, automatically on view | `YAHOO_AUCTIONS_ADAPTER.resolver.resolveSource` |
| `fetch GET /@{handle}` | `www.youtube.com` | Block click on a handle card whose alias is unknown | `YOUTUBE_ADAPTER.resolver.canonicalize` |
| `fetch GET /channel/{UC…}` | `www.youtube.com` | Block click on a UC card whose handle is unknown | `YOUTUBE_ADAPTER.resolver.findHandleAlias` |
| `fetch GET /oembed?format=json&url=https://www.youtube.com/shorts/{videoId}` | `www.youtube.com` | Each uncached Shorts card on Home or search, automatically on view | `YOUTUBE_ADAPTER.resolver.resolveShortsSource` |

Nothing else is requested: mascot images are extension resources (`chrome.runtime.getURL`), and the
kitepon.dev links (placeholder mascot, popup footer) are user-clicked navigations with fixed UTM
parameters. There is no analytics or backend.

## 4. State ownership and failure behaviour

### 4-1. Ownership

| State | Owner (single writer API) | Notes |
|---|---|---|
| `blockedSources`, `blockedKeywords`, `displayMode`, `sourceAliases` (sync) | `src/storage.js` | Any UI may call the API; key shapes live only in `storage.js` |
| `itemSourceCache` (local) | `src/storage.js` (`get/setCachedSource`, `clearCache`) | Written for AliExpress by `mtop.js`, for other pattern C sites by `content-search.js`, for YouTube Shorts by `adapters/youtube.js` |
| Shorts video id → source (`shortsSourceByVideoId`) | `src/adapters/youtube.js` module scope | Per page; `null` while resolving or after a failure |
| Per-page card state (`directCardInfo`, `asyncCardsByItemId`, `sourceIdByItemId`, button maps) | `CB_SEARCH.init` closure | Lost on reload; per content-script instance |
| Floating button (`floatingButton`, `floatingHoverCard`, …) | `src/content-search.js` module scope | One per page; only YouTube creates it |
| Placeholder original-style backup | `originalChildStateByWrapper` WeakMap in each engine | Restored by `removePlaceholder` |
| Locale | `CB_I18N` (`currentLocale`) | Chosen at load from the browser UI language |
| mtop event names | `src/mtop.js` constants (duplicated in `mtop-main-relay.js`) | `cb-mtop-request` / `cb-mtop-response`, detail is a JSON string |

### 4-2. Failure behaviour

| Failure | Result | Code |
|---|---|---|
| Card selector matches 0 cards | Silent; later mutations rescan | `scan` in both engines |
| `getItemId` / `getSource` returns null | Card stays visible; no button | `handleAsyncCard`, `handleDirectCard`, `processCard` |
| Pattern C resolution throws (network, HTTP, no seller link, mtop error, missing `_m_h5_tk` cookie, 10 s timeout) | `console.warn`; card stays visible; not cached; not retried until reload | `handleAsyncCard` queue callback |
| Amazon returns `null` for ≥ 5 cards and 0 successes | One aggregated `console.warn` | `warnIfAllSourcesMissing` |
| YouTube Shorts oEmbed fails (network, HTTP, `author_url` neither `/@…` nor `/channel/UC…`) | `console.warn`; card stays visible without button; not cached; not retried until reload | `requestShortsSource` in `src/adapters/youtube.js` |
| YouTube alias resolution fails on click | No storage write; card shows "Could not resolve identifier" badge (in-card) or a disabled floating button | `ensureRegisterButton` / `handleFloatingButtonClick` → `onResolutionFailed` |
| Floating click cannot re-identify the card | No storage write; button shows "Could not confirm the target" and stays disabled | `handleFloatingButtonClick` |
| Placeholder unblock in `CB_NAME` throws | Button text becomes "Could not unblock" | `buildPlaceholderElement` (content-name.js) |
| Unknown `displayMode` value | Treated as `placeholder`, `console.warn` | `normalizeDisplayMode` |

The rule throughout: when the source cannot be established, the card stays visible and nothing is
written (no partial or guessed block).

## 5. Known gaps (2026-12-05 live check)

| Gap | Where in code | Effect |
|---|---|---|
| AliExpress search cards have no in-page block button | `ALIEXPRESS_ADAPTER.resolver` has no `register`. Adding it alone is not enough: `CB_MTOP` caches the store id only (no name), and with `register` set the engine re-queues every name-less cached item (`handleAsyncCard`), so blocked cards would wait in the 300 ms resolve queue on every load, and blocks would be stored as `source:<id>`. Needs a store name from mtop (field not confirmed live: anti-bot wall) or an engine cache rule | Users block AliExpress stores only from the product page (`CB_ITEM`); search cards then hide by cached store id |
| YouTube Shorts are resolved on view, but `docs/store/privacy.md` still says YouTube requests happen only on block/unblock | `YOUTUBE_ADAPTER.resolver.resolveShortsSource` (oEmbed, §3-6) | The published privacy text and store disclosure must be updated before this ships |

## 6. Verification

`node --test test/*.test.mjs test/adapters/*.test.mjs` and `node scripts/pack.mjs` (CI workflow
`.github/workflows/verify.yml`, job `test-and-package`). Most engine and adapter tests load the scripts into `node:vm` with stub
`chrome`/DOM objects; real-DOM behaviour is confirmed by live browser checks recorded in `docs/evidence/`.

## 7. Differences from older design documents

[design-site-adapter.md](design-site-adapter.md) (2026-08-11) is partly superseded. The code differs as follows:

- Rakuten: code uses `data-shop-id` + `.content.merchant`, not the `www.rakuten.co.jp/{slug}/` link (§2-6).
- Yahoo! Shopping: card selector is the direct-child selector shown in §2-5, and the name comes from the store-home link (§2-6 shows the older selector and name source).
- YouTube: ids are canonicalized to UC through page fetches and `sourceAliases` (sync), not stored "as found" (§3-3); Home (`ytd-rich-item-renderer`) is covered; the watch-page adapter `youtube_watch.js` (§6) was removed.
- Yahoo Auctions: cards and item ids follow the 2026-12 search layout shown in §2-5 here, not `li.Product` / `a[data-auction-id]` (§2-6); the adapter also registers an in-card `出品者` button.
- Pattern C `resolveSource` may return `null` (Amazon direct sale); the adapter contract also gained `register`, `noSourceWarning`, `canonicalize`, `findHandleAlias` and `getTitle` (§2-4 here).
- §4-2 asks the engine to warn when the first scan finds 0 cards; both engines deliberately do not (`scan` comments).
- §5-2 shows `itemSourceCache` values as strings only; adapters with `resolveSource` now store `{sourceId, sourceName}`. §5 does not list `sourceAliases`.
