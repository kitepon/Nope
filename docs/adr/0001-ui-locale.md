# ADR 0001 — UI locale selection

Date: 2026-12-24 (JST)

## Status

Accepted for the 43-LTR-locale UI (Owner GO 2026-12-24). Implementation: Lattice `nope/i18n-43`.

## Context

The extension UI (popup, injected page controls, toasts, error badges, manifest name / description) must
ship in the 43 LTR locales of BellTeam `config/i18n-locales.json`. RTL languages are excluded. There is
no build step and no background service worker.

## Decision

1. **Locale ids** (`CB_I18N.SUPPORTED`): ja en zh-Hans zh-Hant ko es es-419 fr fr-CA de it pt-BR pt-PT nl ru uk pl tr vi th id ms hi bn ta te mr gu kn ml pa ca cs da el fi hr hu nb ro sk sl sv. Default and fallback: `en`.
2. **Selection source** (unchanged): `chrome.i18n.getUILanguage()`, else `navigator.language`.
3. **Matching** (`selectLocale`): `_` is read as `-`, any `@…` / `.…` suffix is dropped, and only the
   subtags before the first one-letter singleton (`-u-`, `-x-`) are read as primary, script (4 letters) and
   region (2 letters or 3 digits). First rule that applies, case-insensitive:

| Input | Result |
|---|---|
| empty / missing | en |
| script `arab`, `aran`, `hebr`, `thaa` or `syrc` (RTL) | en |
| `zh`: script `hant`, or region tw/hk/mo without script `hans` | zh-Hant |
| other `zh` | zh-Hans |
| `es`: no region or `ES` / any other region | es / es-419 |
| `fr`: region `CA` / otherwise | fr-CA / fr |
| `pt`: no region or `BR` / any other region | pt-BR / pt-PT |
| `nb`, `no`, `nn` | nb |
| `in` | id |
| primary subtag is a supported id | that id |
| anything else | en |

4. **Catalogs**: the full UI catalog stays in `CB_I18N.MESSAGES` (`src/i18n.js`), one entry per id with
   the same keys and the same `$n` placeholders as `en`. No new runtime file, so `manifest.json` load
   order does not change.
5. **Manifest strings**: `default_locale` stays `en`. `_locales/<dir>/messages.json` holds `extName`,
   `extDescription`, `extTitle`, identical to `CB_I18N.MESSAGES`. Chrome supports 41 of the ids:
   `zh-Hans`→`zh_CN`, `zh-Hant`→`zh_TW`, `es-419`→`es_419`, `pt-BR`→`pt_BR`, `pt-PT`→`pt_PT`,
   `nb`→both `no` (the Web Store's code) and `nb` (what the browser reports; with `no` alone Chromium shows
   English); `fr-CA` and `pa` have no directory (Chrome shows `fr` and `en` there). `extName` is at most
   75 characters and `extDescription` at most 132 in every locale.
6. **Tags, direction and dates**: `localeTag()` returns the id. Popup `<html>` and the nine elements
   injected into pages (`CB_SEARCH`: placeholder, register button, resolution-error badge, floating button;
   `CB_NAME`: placeholder, source button, toast; `CB_ITEM`: block button, toast) get `lang` and
   `dir="ltr"` through `CB_I18N.mark(el)`. `dateLocale()` returns `ja-JP` for `ja`, otherwise the id.
7. **Fonts and layout**: popup CSS uses a system font stack (Japanese families only under `:lang(ja)`);
   outside `ja`, injected roots set `system-ui, sans-serif`. Letter spacing and uppercase transforms apply
   only under `en`. Long strings wrap inside the card and the 320px popup.
8. **Translation rules**: brand and site names (Nope, kitepon.dev, Amazon, YouTube, …) stay verbatim except
   where the site has its own local name. Entity nouns are substituted into `$1`, so languages with
   gender or case phrase those sentences with the noun in apposition (e.g. "Block: $1"). Regional pairs
   (es/es-419, fr/fr-CA, pt-BR/pt-PT, zh-Hans/zh-Hant) are written separately.
9. **Out of scope**: no in-extension language switcher; no Chrome Web Store scrape or submit from agents.

## Consequences

- Tests pin the matching table, key / placeholder parity across all ids, no empty values, the manifest
  length limits, `_locales` identity, no kana outside `ja`, no Han outside `ja` / `zh-*`, regional pairs that
  differ, and no value left identical to English except an explicit allowlist in the test.
- Known limit: Chromium on Linux reports `fr` for a `fr-CA` setting and `en-US` for `pa` (checked
  2026-12-24), so those two catalogs show only on a browser that reports them.
- Whether the Web Store upload accepts the extra `_locales/nb` is checked at release.
