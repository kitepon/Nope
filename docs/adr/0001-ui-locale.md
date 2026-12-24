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
3. **Matching** (`selectLocale`, case-insensitive, `_` treated as `-`), first rule that applies:

| Input tag | Result |
|---|---|
| empty / missing | en |
| has an `arab` subtag (e.g. `pa-Arab-PK`) | en |
| `zh` with `hant`, or `zh` with region tw/hk/mo and no `hans` | zh-Hant |
| other `zh` | zh-Hans |
| `es`, `es-ES` | es |
| any other `es-*` | es-419 |
| `fr-CA` | fr-CA |
| `pt`, `pt-BR` | pt-BR |
| any other `pt-*` | pt-PT |
| primary `nb`, `no`, `nn` | nb |
| primary subtag is a supported id | that id |
| anything else | en |

4. **Catalogs**: the full UI catalog stays in `CB_I18N.MESSAGES` (`src/i18n.js`), one entry per id with
   the same keys and the same `$n` placeholders as `en`. No new runtime file, so `manifest.json` load
   order does not change.
5. **Manifest strings**: `default_locale` stays `en`. `_locales/<dir>/messages.json` holds `extName`,
   `extDescription`, `extTitle`, identical to `CB_I18N.MESSAGES`. Chrome supports 41 of the ids:
   `zh-Hans`→`zh_CN`, `zh-Hant`→`zh_TW`, `es-419`→`es_419`, `pt-BR`→`pt_BR`, `pt-PT`→`pt_PT`,
   `nb`→`no`; `fr-CA` and `pa` have no directory (Chrome shows `fr` and `en` there). `extName` is at most
   75 characters and `extDescription` at most 132 in every locale.
6. **Tags and dates**: `localeTag()` returns the id; popup `<html lang>` and the root of every element
   injected into a page carry it. `dateLocale()` returns `ja-JP` for `ja`, otherwise the id.
7. **Fonts**: the popup and injected CSS must not force Japanese font families on `zh-*` and `ko`.
8. **Translation rules**: brand and site names (Nope, kitepon.dev, Amazon, YouTube, …) stay verbatim except
   where the site has its own local name. Entity nouns are substituted into `$1`, so languages with
   gender or case phrase those sentences with the noun in apposition (e.g. "Block: $1"). Regional pairs
   (es/es-419, fr/fr-CA, pt-BR/pt-PT, zh-Hans/zh-Hant) are written separately.
9. **Out of scope**: no in-extension language switcher; no Chrome Web Store scrape or submit from agents.

## Consequences

- Tests pin the matching table, key / placeholder parity across all ids, no empty values, the manifest
  length limits and `_locales` identity.
- Known limit: `fr-CA` and `pa` show only if the browser reports that UI language; whether desktop Chrome
  offers them is not verified.
