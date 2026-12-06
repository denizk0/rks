// Both pages (the old one and «помощник») show a loading window while they wait for data, from the first moment
// until everything is fetched, so nobody is left guessing whether the page works.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const GAS = path.resolve(import.meta.dirname, '../gas');
const read = name => fs.readFileSync(path.join(GAS, name), 'utf8');
const PAGES = [
  { page: 'Index.html', client: 'Client.html', styles: 'Styles.html' },
  { page: 'Wizard.html', client: 'WizardClient.html', styles: 'WizardStyles.html' },
];
const moduleScript = html => (/<script type="module">([\s\S]*)<\/script>/.exec(html) || [])[1] || '';

for (const { page, client, styles } of PAGES) {
  test(`${page}: the loading window is there and visible from the start`, () => {
    const html = read(page);
    const tag = /<div[^>]*id="busy"[^>]*>/.exec(html);
    assert.ok(tag, '#busy exists');
    assert.ok(!/\shidden\b/.test(tag[0]), '#busy is shown until the first data has arrived');
    assert.ok(/role="status"/.test(tag[0]), 'screen readers hear it');
    assert.ok(/id="busyText"[^>]*>Загружаю данные…</.test(html), 'it says what is happening');
  });

  test(`${page}: if the page never comes to life, the loading window says to reload it`, () => {
    const html = read(page);
    assert.ok(/<script>[\s\S]*__rksReady[\s\S]*Обновите страницу[\s\S]*<\/script>/.test(html));
    assert.ok(moduleScript(read(client)).includes('window.__rksReady = true'));
  });

  test(`${client}: every server request goes through the loading window, each with its own text`, () => {
    const js = moduleScript(read(client));
    const callFn = /function call\(fn, \.\.\.args\) \{([\s\S]*?)\n\}/.exec(js);
    assert.ok(callFn, 'call() found');
    assert.ok(callFn[1].includes('busy('), 'call() shows the loading window');
    const texts = /const BUSY_TEXT = \{([\s\S]*?)\};/.exec(js);
    assert.ok(texts, 'BUSY_TEXT found');
    const used = new Set([...js.matchAll(/call\('(api\w+)'/g)].map(m => m[1]));
    assert.ok(used.size >= 5);
    for (const api of used) assert.ok(new RegExp(`\\b${api}:`).test(texts[1]), `${api} has a loading text`);
  });

  test(`${client}: reading the PDF and preparing photos (before any request) also show the loading window`, () => {
    const js = moduleScript(read(client));
    assert.ok(/busy\('Читаю квитанцию…'/.test(js));
    assert.ok(/busy\('Готовлю фото…'/.test(js));
  });

  test(`${styles}: the loading window has a spinner and really hides when done`, () => {
    const css = read(styles);
    assert.ok(/\.busy\[hidden\]\s*\{[^}]*display:\s*none/.test(css));
    assert.ok(/\.spinner\s*\{[^}]*animation:/.test(css));
    assert.ok(/@keyframes spin/.test(css));
  });
}
