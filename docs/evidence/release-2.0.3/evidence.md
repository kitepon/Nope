# Nope 2.0.3 release package evidence

- Date: 2026-12-06 13:10 JST (updated after merging PR #13: AliExpress search-card store block button)
- Package: `dist/nope-v2.0.3.zip` (built with `node scripts/pack.mjs`; `dist/` is git-ignored)
- Size: 254,673 bytes, 28 entries, `unzip -t`: no errors
- SHA-256: `4d5492bf590780d050b717dc7211244e9e2331de0989df1b6e1c28821d65c4a2`
- Reproducible: a second `node scripts/pack.mjs` run produced the same SHA-256.
- `manifest.json` inside the ZIP: `"version": "2.0.3"`

## Tests

- `node --test test/*.test.mjs test/adapters/*.test.mjs` (the CI command): **289 tests, 289 pass, 0 fail**.
  - Locally on Node 26.14 the combined run printed a summary of only 76 tests (all pass); running each of the 20 files separately gives 286/286 pass. The CI "Verify" job (Node 22) runs the combined command and is the reference count.

## Package smoke

The ZIP was unzipped into a fresh directory (`/tmp/nope-t05/ext`, removed afterwards) and loaded unpacked
(`--load-extension`) in Playwright Chromium (playwright-core 1.64, new headless, locale ja-JP, logged out, fresh profile).
Every block was made with the real in-page button (or the popup for keywords); "after reload" is a full page reload.
Display mode: placeholder.

| Surface | Result | What was seen |
|---|---|---|
| AliExpress search | Cards detected; store lookup blocked by anti-bot (not verifiable in automation) | `ja.aliexpress.com/w/wholesale-イヤホン.html`: 60 cards (`a.search-card-item`), 37 `/item/<id>.html` + 23 `/ssr/...?productIds=<id>` link cards. The extension issued 58 product-to-store lookups (`mtop.aliexpress.pdp.pc.query`, HTTP 200), so /ssr/ cards were looked up too; every lookup returned `FAIL_SYS_USER_VALIDATE / RGV587_ERROR` (anti-bot wall), so 0 stores were cached and nothing could be hidden. No captcha frame on the search page itself. |
| Rakuten search | PASS | 46 cards, 45 in-card buttons. Blocked "GraceVally 楽天市場店": 3 placeholders at once, 3 after reload. |
| Yahoo! Shopping search | PASS | 44 cards, 30 in-card buttons (PR cards skipped by design). Blocked "Anker 公式ストア ヤフー店": 3 placeholders, 3 after reload. |
| Yahoo Auctions search | PASS | New layout (`/search/search/<q>/0`): 53 cards, in-card "この出品者をブロック" button. Blocked seller "goanshinkudasai": 4 cards of that seller became placeholders at once and stayed after reload. 53 seller lookups cached. |
| Amazon.co.jp search | PASS | 48 cards; buttons appear as sellers resolve. Blocked marketplace seller "AnkerDirect" (A2Q9OW6QVJC5XE): 5 placeholders at once, 6 after reload. |
| YouTube search (incl. Shorts) | PASS | Videos: blocked "元野良猫チャチャとR me" from the floating button (1 placeholder). After reload the search result order changed, so it was re-checked with a search for that channel: 21 video cards, every card of the channel was a placeholder, 0 visible. Shorts: "猫 shorts" shelf (50 Shorts cards); blocked "ズピック Zopick" from a Shorts card (channel resolved by oEmbed); stayed blocked after reload. |
| YouTube Home (incl. Shorts) | PASS | Logged-out Home is empty until a video is watched, so one video was watched in the test profile. Opened from a `/watch` page and moved to Home with the logo link (SPA navigation, no reload): 58 cards, 20 Shorts, floating button active. Blocked a video channel ("コロッケの飼い主 ゴールデンレトリバー3歳") and a Shorts channel ("クスっと笑える犬の知恵袋"); a Home Short of the first channel was hidden too. Both stayed blocked after reload. |
| Yahoo News / Yahoo! JAPAN | PASS | Publisher: Yahoo News 50 cards / 42 buttons, blocked "ENCOUNT" (2 placeholders, kept after reload); Yahoo! JAPAN 51 cards / 51 buttons, blocked "産経新聞" (1 placeholder, kept after reload). Keyword: added "松本人志" (Yahoo News) and "岡村隆史" (Yahoo! JAPAN) in the popup; the matching card became a keyword placeholder without reloading the page, and after reload 0 visible cards contained the word. |
| Popup list while open | PASS | Popup page kept open (10 entries). Blocked "古宮shop" on a Rakuten page in another tab; without reloading, the popup list showed 11 entries with "楽天市場 (2) 古宮shop". |

Cleanup: every blocked source and keyword was removed with the popup "削除" buttons; `blockedSources` and `blockedKeywords`
were empty at the end. The browser profile and the unpacked directory under `/tmp` were deleted.

## Real-browser check for AliExpress mtop (2026-12-06 JST)

- Checked on the Owner's real Mac Chrome (`ja.aliexpress.com`, Nope 2.0.2 enabled): `mtop.aliexpress.pdp.pc.query` returned `ret: ["SUCCESS::调用成功"]` both on product pages and from Nope's own `cb-mtop-request` JSONP call on search pages (regular `/item/` and `/ssr/...?productIds=` products alike). Confirmed `data.result.SHOP_CARD_PC.sellerInfo.storeNum` matches DOM `/store/<id>` and `data.result.SHOP_CARD_PC.storeName` holds the displayed store name.

## Not verifiable here

- AliExpress in-card button visual click smoke inside headless Playwright (anti-bot wall still rejects automated browsers; verified by unit tests + real Chrome mtop check above, and included in post-publish live smoke).
- Logged-in behaviour on every site.
- The Chrome Web Store dashboard view of the package (upload is the Owner's step; see `docs/store/submission-checklist.md`).
