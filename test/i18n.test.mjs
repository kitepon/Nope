import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { I18N_SRC, loadI18n } from './helpers/vm-i18n.mjs';

const repoRoot = path.resolve(import.meta.dirname, '..');
const HAS_CJK = /[\u3040-\u30ff\u4e00-\u9fff]/;

function loadWith(globals) {
  const context = vm.createContext(globals);
  vm.runInContext(readFileSync(I18N_SRC, 'utf8'), context);
  return vm.runInContext('CB_I18N', context);
}

test('selectLocale follows the ADR 0001 table', () => {
  const i18n = loadWith({});
  const cases = {
    ja: ['ja', 'ja-JP', 'ja_JP', 'ja-JP-mac', 'ja_JP.UTF-8'],
    en: ['en', 'en-US', '', 'xx', 'fil', 'ar', 'he-IL', 'pa-Arab-PK', 'ms-Arab'],
    'zh-Hans': ['zh', 'zh-CN', 'zh-SG', 'zh-Hans-HK'],
    'zh-Hant': ['zh-TW', 'zh-HK', 'zh-MO', 'zh-Hant', 'zh-Hant-CN'],
    es: ['es', 'es-ES', 'es-Latn-ES', 'es-u-hc-h23'],
    'es-419': ['es-419', 'es-MX', 'es-US'],
    fr: ['fr', 'fr-FR'],
    'fr-CA': ['fr-CA', 'fr-Latn-CA'],
    'pt-BR': ['pt', 'pt-BR', 'pt-Latn-BR', 'pt-u-hc-h23'],
    'pt-PT': ['pt-PT', 'pt-AO'],
    nb: ['nb', 'no', 'nn-NO'],
    id: ['id', 'in-ID'],
    de: ['de-CH'],
  };
  for (const [expected, tags] of Object.entries(cases)) {
    for (const tag of tags) assert.equal(i18n.selectLocale(tag), expected, tag);
  }
  assert.equal(i18n.selectLocale(undefined), 'en');
  assert.equal(i18n.selectLocale(null), 'en');
});

test('detectLanguage prefers chrome.i18n.getUILanguage over navigator.language', () => {
  const i18n = loadWith({
    chrome: { i18n: { getUILanguage: () => 'ja-JP' } },
    navigator: { language: 'en-US' },
  });
  assert.equal(i18n.detectLanguage(), 'ja-JP');
  assert.equal(i18n.getLocale(), 'ja');
});

test('detectLanguage falls back to navigator.language then English', () => {
  const fromNavigator = loadWith({ navigator: { language: 'fr-FR' } });
  assert.equal(fromNavigator.detectLanguage(), 'fr-FR');
  assert.equal(fromNavigator.getLocale(), 'fr');

  const fromMissing = loadWith({});
  assert.equal(fromMissing.detectLanguage(), 'en');
  assert.equal(fromMissing.getLocale(), 'en');
});

const CHROME_DIRS = { 'zh-Hans': 'zh_CN', 'zh-Hant': 'zh_TW', 'es-419': 'es_419', 'pt-BR': 'pt_BR', 'pt-PT': 'pt_PT', nb: 'nb', 'fr-CA': null, pa: null };
// Values that are legitimately the same as English (brands, site names, loan words).
const SAME_AS_ENGLISH_KEYS = /^(extTitle|site_.+)$/;
const SAME_AS_ENGLISH_VALUES = new Set(['fr:entitySource', 'fr-CA:entitySource', 'nl:entityShop', 'da:entityShop', 'sv:entityShop', 'id:entityChannel']);
const placeholders = (value) => (value.match(/\$\d*/g) || []).sort().join();

test('every supported locale has a complete, translated catalog', () => {
  const i18n = loadWith({});
  const { en } = i18n.MESSAGES;
  assert.equal(i18n.DEFAULT_LOCALE, 'en');
  assert.equal(i18n.SUPPORTED.length, 43);
  assert.deepEqual(Object.keys(i18n.MESSAGES).sort(), [...i18n.SUPPORTED].sort());
  for (const locale of i18n.SUPPORTED) {
    const catalog = i18n.MESSAGES[locale];
    assert.deepEqual(Object.keys(catalog).sort(), Object.keys(en).sort(), locale);
    for (const [key, value] of Object.entries(catalog)) {
      const at = `${locale} ${key}: ${value}`;
      assert.ok(value.trim(), at);
      assert.equal(placeholders(value), placeholders(en[key]), at);
      if (locale !== 'ja') assert.doesNotMatch(value, /[\p{Script=Hiragana}\p{Script=Katakana}]/u, at);
      if (locale !== 'ja' && !locale.startsWith('zh-')) assert.doesNotMatch(value, /\p{Script=Han}/u, at);
      if (locale !== 'en' && !SAME_AS_ENGLISH_KEYS.test(key) && !SAME_AS_ENGLISH_VALUES.has(`${locale}:${key}`)) {
        assert.notEqual(value, en[key], at);
      }
    }
    assert.ok([...catalog.extName].length <= 75, `${locale} extName`);
    assert.ok([...catalog.extDescription].length <= 132, `${locale} extDescription`);
  }
  for (const [a, b] of [['es', 'es-419'], ['fr', 'fr-CA'], ['pt-BR', 'pt-PT'], ['zh-Hans', 'zh-Hant']]) {
    assert.notDeepEqual(i18n.MESSAGES[a], i18n.MESSAGES[b], `${a} and ${b}`);
  }
});

test('mark() sets language and direction, and a non-Japanese font outside ja', () => {
  const i18n = loadWith({});
  i18n.setLocale('zh-TW');
  assert.deepEqual({ ...i18n.mark({ style: {} }) }, { lang: 'zh-Hant', dir: 'ltr', style: { fontFamily: 'system-ui, sans-serif' } });
  i18n.setLocale('ja');
  assert.deepEqual({ ...i18n.mark({ style: {} }) }, { lang: 'ja', dir: 'ltr', style: {} });
});

test('every English UI string exists and is not leftover Japanese', () => {
  const i18n = loadWith({});
  const required = [
    'extName', 'extDescription', 'extTitle',
    'displayModeLegend', 'displayModePlaceholder', 'displayModeCollapse',
    'emptyBlocked', 'emptyKeywords', 'keywordAlreadyAdded',
    'blockThisStore', 'blockThisSource', 'blockThisEntity',
    'unblock', 'blockedToast', 'unblockedToast',
    'resolutionFailed', 'targetUnconfirmed',
  ];
  for (const key of required) {
    const value = i18n.MESSAGES.en[key];
    assert.equal(typeof value, 'string', key);
    assert.ok(value.length > 0, key);
    assert.equal(HAS_CJK.test(value), false, `${key} still contains Japanese: ${value}`);
  }
  for (const [key, value] of Object.entries(i18n.MESSAGES.en)) {
    assert.equal(typeof value, 'string', key);
    assert.ok(value.length > 0, key);
  }
});

test('t() substitutes placeholders in the selected locale', () => {
  const i18n = loadWith({});
  i18n.setLocale('en');
  assert.equal(i18n.t('blockedToast', 'Shop A'), 'Blocked Shop A');
  assert.equal(i18n.t('blockThisEntity', 'shop'), '🚫 Block this shop');
  i18n.setLocale('ja');
  assert.equal(i18n.t('blockedToast', 'Shop A'), 'Shop A をブロックしました');
  assert.equal(i18n.t('blockThisEntity', 'ショップ'), '🚫 このショップをブロック');
});

test('entity() maps adapter labels and English keys', () => {
  const i18n = loadWith({});
  i18n.setLocale('en');
  assert.equal(i18n.entity('ショップ'), 'shop');
  assert.equal(i18n.entity('出品者'), 'seller');
  assert.equal(i18n.entity('チャンネル'), 'channel');
  assert.equal(i18n.entity('shop'), 'shop');
  i18n.setLocale('ja');
  assert.equal(i18n.entity('shop'), 'ショップ');
  assert.equal(i18n.entity(undefined), 'チャンネル');
});

test('_locales has exactly the Chrome-supported locales and matches the runtime catalog', () => {
  const i18n = loadWith({});
  const shipped = [...i18n.SUPPORTED].map((locale) => [locale, locale in CHROME_DIRS ? CHROME_DIRS[locale] : locale])
    .filter(([, dir]) => dir);
  shipped.push(['nb', 'no']); // Chrome UI reports nb, the Web Store lists `no`
  assert.equal(shipped.length, 42);
  assert.deepEqual(readdirSync(path.join(repoRoot, '_locales')).sort(), shipped.map(([, dir]) => dir).sort());
  for (const [locale, dir] of shipped) {
    const chromeMessages = JSON.parse(readFileSync(path.join(repoRoot, '_locales', dir, 'messages.json'), 'utf8'));
    for (const key of ['extName', 'extDescription', 'extTitle']) {
      assert.equal(chromeMessages[key].message, i18n.MESSAGES[locale][key], `${locale} ${key}`);
    }
  }
});

test('manifest uses chrome.i18n placeholders and default_locale en', () => {
  const manifest = JSON.parse(readFileSync(path.join(repoRoot, 'manifest.json'), 'utf8'));
  assert.equal(manifest.default_locale, 'en');
  assert.equal(manifest.name, '__MSG_extName__');
  assert.equal(manifest.description, '__MSG_extDescription__');
  assert.equal(manifest.action.default_title, '__MSG_extTitle__');
  for (const entry of manifest.content_scripts) {
    if (entry.world === 'MAIN') continue;
    assert.ok(entry.js.includes('src/i18n.js'), `${entry.matches} is missing src/i18n.js`);
    const i18nIndex = entry.js.indexOf('src/i18n.js');
    const firstUserScript = entry.js.findIndex((file) => (
      file.startsWith('src/content-') || file.startsWith('src/adapters/')
    ));
    if (firstUserScript >= 0) {
      assert.ok(i18nIndex < firstUserScript, `${entry.matches} loads i18n after UI scripts`);
    }
  }
});

test('popup HTML is locale-neutral and filled by data-i18n keys', () => {
  const html = readFileSync(path.join(repoRoot, 'popup', 'popup.html'), 'utf8');
  assert.match(html, /src="\.\.\/src\/i18n\.js"/);
  assert.match(html, /data-i18n="displayModeLegend"/);
  assert.match(html, /data-i18n="addKeyword"/);
  assert.match(html, /data-i18n-placeholder="keywordPlaceholder"/);
  assert.doesNotMatch(html, /ブロック済みの表示/);
  assert.doesNotMatch(html, /キャッシュクリア/);
});

test('loadI18n helper can pin Japanese for existing UI tests', () => {
  const context = vm.createContext({});
  const i18n = loadI18n(context, 'ja');
  assert.equal(i18n.getLocale(), 'ja');
  assert.equal(i18n.t('unblock'), 'ブロック解除');
});
