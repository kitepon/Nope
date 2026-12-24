# Nope 2.1.0 release package evidence

- Date: 2026-12-24 JST
- Package: `dist/nope-v2.1.0.zip` (`node scripts/pack.mjs`; `dist/` is git-ignored)
- Size: 296,819 bytes, 68 files
- SHA-256: `ad9a5b14a369455c330e120927b0ff5367db3b8c26fe99a3b97eafa05d4e8954` (same on a second build)
- `manifest.json` inside the ZIP: `"version": "2.1.0"`
- Live store before this release: 2.0.3 (Chrome update service, 2026-12-24)

## Tests

`TESTGATE_FULL=1 node --test test/*.test.mjs test/adapters/*.test.mjs`: 291 tests, 291 pass.

## Package smoke

The ZIP unzipped into a fresh directory and loaded unpacked in Playwright Chromium (chromium-1260, headless, logged out, fresh profile per language) on main-server.

| Browser language | Popup | Rakuten search: block a shop, reload |
|---|---|---|
| ja | 2.1.0, Japanese | 45 placeholders, Japanese button and placeholder |
| de | 2.1.0, German | 45 placeholders, German button and placeholder |
| en-US | 2.1.0, English | 45 placeholders, English button and placeholder |

The one page error per run is thrown by Rakuten's own script and also occurs with 2.0.3.

The 43-locale screen check of the UI itself was done on the merged feature (PR #16).
