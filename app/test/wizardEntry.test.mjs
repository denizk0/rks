// The app has one page (Wizard.html): what doGet serves and what the person reads about it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadGas } from './gas-context.mjs';

const GAS = path.resolve(import.meta.dirname, '../gas');

function servedPage(e) {
  const g = loadGas();
  const seen = {};
  const out = { setTitle(t) { seen.title = t; return out; }, addMetaTag() { return out; } };
  g.HtmlService = { createTemplateFromFile: name => { seen.page = name; return { evaluate: () => out }; } };
  g.doGet(e);
  return seen;
}

test('doGet serves the one page, also for the old «?ui=wizard» links', () => {
  for (const e of [undefined, { parameter: {} }, { parameter: { ui: 'wizard' } }]) {
    assert.deepEqual(servedPage(e), { page: 'Wizard', title: 'RKS — счёт арендатору' });
  }
});

test('the old page is gone', () => {
  for (const f of ['Index.html', 'Client.html', 'Styles.html']) assert.ok(!fs.existsSync(path.join(GAS, f)), f);
});

test('people read neither «помощник» nor «мастер», and nothing about a new or old version', () => {
  for (const f of ['MenuInfo.js', 'Menu.js', 'Api.js', 'Wizard.html', 'WizardClient.html']) {
    const text = fs.readFileSync(path.join(GAS, f), 'utf8');
    assert.ok(!/мастер|помощник/i.test(text), f);
    assert.ok(!/(нов|стар)(ая|ой|ую) верси/i.test(text), f + ' talks about versions');
  }
});
