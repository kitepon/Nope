import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import test from 'node:test';

const screenshots = [
  'screenshot-01-placeholder.png',
  'screenshot-02-block-source.png',
  'screenshot-03-manage.png',
  'screenshot-04-display-modes.png',
  'screenshot-05-supported-and-private.png',
];

const rawCaptures = [
  '01-placeholder-raw.png',
  '02-block-control-raw.png',
  '02-blocked-result-raw.png',
  '03-popup-raw.png',
  '04-collapse-raw.png',
];

function pngHeader(buffer) {
  assert.deepEqual(
    [...buffer.subarray(0, 8)],
    [137, 80, 78, 71, 13, 10, 26, 10],
    'PNG signature must be valid',
  );
  return {
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
    bitDepth: buffer[24],
    colorType: buffer[25],
  };
}

test('Store screenshots are five full-size 8-bit RGB PNGs', async () => {
  for (const filename of screenshots) {
    for (const directory of ['assets/store', 'assets/store/en']) {
      const header = pngHeader(await readFile(`${directory}/${filename}`));
      assert.deepEqual(header, {
        width: 1280,
        height: 800,
        bitDepth: 8,
        colorType: 2,
      }, `${directory}/${filename}`);
    }
  }
});

test('Store icon and small promo match the dashboard dimensions', async () => {
  for (const promoPath of ['assets/store/small-promo-440x280.png', 'assets/store/en/small-promo-440x280.png']) {
    const promo = pngHeader(await readFile(promoPath));
    assert.deepEqual(promo, {
      width: 440,
      height: 280,
      bitDepth: 8,
      colorType: 2,
    }, promoPath);
  }

  const icon = pngHeader(await readFile('assets/store/store-icon-128.png'));
  assert.deepEqual(icon, {
    width: 128,
    height: 128,
    bitDepth: 8,
    colorType: 6,
  });
});

test('Every published visual has a retained raw browser source', async () => {
  const actual = new Set(await readdir('docs/evidence/store-v2.0.1'));
  for (const filename of rawCaptures) assert.ok(actual.has(filename), filename);

  const provenance = await readFile('docs/evidence/store-v2.0.1/README.md', 'utf8');
  assert.match(provenance, /Chrome for Testing 152\.0\.7977\.42/);
  assert.match(provenance, /manifest version: `2\.0\.1`/);
  assert.match(provenance, /実extension UIから操作した/);
});

test('listing references only the current five screenshots and current Store assets', async () => {
  const listing = await readFile('docs/store/listing.md', 'utf8');
  for (const filename of screenshots) assert.match(listing, new RegExp(filename.replaceAll('.', '\\.')));
  assert.match(listing, /assets\/store\/small-promo-440x280\.png/);
  assert.match(listing, /assets\/store\/en\/small-promo-440x280\.png/);
  assert.match(listing, /assets\/store\/store-icon-128\.png/);
  for (const filename of screenshots) {
    assert.match(listing, new RegExp(`assets/store/en/${filename.replaceAll('.', '\\.')}`));
  }
  assert.doesNotMatch(listing, /Featured/);
  assert.match(listing, /Do not create/);

  for (const oldAsset of ['ac3-placeholder.png', 'ac2-popup.png', 'ac5-collapse.png', 'ac3-unblock.png']) {
    assert.doesNotMatch(listing, new RegExp(oldAsset.replaceAll('.', '\\.')));
  }
});

test('listing, privacy, and submission checklist share the v2.1.0 data boundary', async () => {
  const [manifestText, listing, privacy, checklist] = await Promise.all([
    readFile('manifest.json', 'utf8'),
    readFile('docs/store/listing.md', 'utf8'),
    readFile('docs/store/privacy.md', 'utf8'),
    readFile('docs/store/submission-checklist.md', 'utf8'),
  ]);
  const manifest = JSON.parse(manifestText);

  assert.equal(manifest.version, '2.1.0');
  assert.match(listing, /v2\.1\.0時点/);
  assert.match(listing, /Live public package is \*\*v2\.0\.3\*\*/);
  assert.doesNotMatch(listing, /Next ship is \*\*v2\.0\.2\*\*/);
  assert.doesNotMatch(listing, /Live listing is still v2\.0\.1/);
  assert.doesNotMatch(checklist, /次の提出版はv2\.0\.2/);
  assert.doesNotMatch(checklist, /ライブCWSのv2\.0\.1は一般公開済み/);
  assert.match(checklist, /現行公開packageはv2\.0\.3/);
  assert.match(checklist, /nope-v2\.1\.0\.zip/);
  assert.match(checklist, /配布packageはversion `2\.1\.0`/);
  for (const doc of [listing, privacy]) assert.match(doc, /youtube\.com\/oembed/);
  assert.deepEqual(manifest.permissions, ['storage']);
  for (const entry of manifest.content_scripts) {
    for (const match of entry.matches) assert.ok(listing.includes(match), match);
  }

  for (const category of ['Authentication information', 'Web history', 'Website content']) {
    assert.ok(listing.includes(category), `listing: ${category}`);
    assert.ok(privacy.includes(category), `privacy: ${category}`);
    assert.ok(checklist.includes(category), `checklist: ${category}`);
  }

  assert.match(listing, /Remote code declaration[\s\S]*「はい、リモートコードを使用しています」/);
  assert.match(listing, /Hide unwanted content on the pages you are viewing/);
  assert.match(listing, /Language \(default listing\).*: English/);
  assert.match(listing, /https:\/\/kitepon\.dev\/products\/nope\//);
  assert.match(listing, /https:\/\/github\.com\/kitepon\/Nope\/issues/);
  assert.match(listing, /一般公開済み/);
  assert.match(listing, /https:\/\/chromewebstore\.google\.com\/detail\/bodffbgmcokkhlibiehhelefknmbiaaf/);
  assert.doesNotMatch(listing, /再審査中/);
  assert.doesNotMatch(listing, /publishはこのlisting契約の作成範囲外であり、未実施/);
  assert.match(checklist, /Visibility: \*\*Public\*\*/);
  assert.match(checklist, /一般公開済み/);
  assert.match(checklist, /https:\/\/chromewebstore\.google\.com\/detail\/bodffbgmcokkhlibiehhelefknmbiaaf/);
  assert.match(checklist, /再審査中ではない/);
  assert.match(checklist, /English \(en\) as the default listing locale/);
  assert.doesNotMatch(checklist, /Data usage 各項目: すべて「該当なし」/);
  assert.doesNotMatch(listing, /【対応サイト】/);
});

test('every packaged locale except nb has a store description within the store limit', async () => {
  const kit = JSON.parse(await readFile('docs/store/cws-descriptions.json', 'utf8'));
  const locales = (await readdir('_locales')).filter((name) => name !== 'nb');
  assert.deepEqual(Object.keys(kit).sort(), locales.sort());
  for (const [locale, text] of Object.entries(kit)) assert.ok(text.length > 0 && text.length <= 16000, locale);
});
