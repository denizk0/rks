// How the wizard is reached: doGet picks the page, the RKS menu item links to the beta deployment.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadGas, TEST_ENV } from './gas-context.mjs';

function servedPage(e) {
  const g = loadGas();
  const seen = {};
  const out = { setTitle(t) { seen.title = t; return out; }, addMetaTag() { return out; } };
  g.HtmlService = { createTemplateFromFile: name => { seen.page = name; return { evaluate: () => out }; } };
  g.doGet(e);
  return seen;
}

test('doGet serves the old page by default and the wizard only with ?ui=wizard', () => {
  assert.equal(servedPage().page, 'Index');
  assert.equal(servedPage({ parameter: {} }).page, 'Index');
  assert.equal(servedPage({ parameter: { ui: 'other' } }).page, 'Index');
  assert.equal(servedPage({ parameter: { ui: 'wizard' } }).page, 'Wizard');
  assert.equal(servedPage().title, 'RKS — счёт арендатору');
  assert.equal(servedPage({ parameter: { ui: 'wizard' } }).title, 'RKS — счёт арендатору (новая версия)');
});

test('wizardUrl points at the beta deployment, or is null while it is not released', () => {
  const g = loadGas({ ...TEST_ENV, WIZARD_DEPLOYMENT_ID: 'AKfycb-w' });
  assert.equal(g.wizardUrl(), 'https://script.google.com/macros/s/AKfycb-w/exec?ui=wizard');
  assert.equal(loadGas().wizardUrl(), null);
});

test('openWizardOutcome: a link to the new version, or a note that it is not released yet', () => {
  const g = loadGas();
  const ok = g.openWizardOutcome('https://x/exec?ui=wizard');
  assert.equal(ok.ok, true);
  assert.equal(ok.link.url, 'https://x/exec?ui=wizard');
  assert.equal(ok.link.text, 'Открыть новую версию RKS');
  const none = g.openWizardOutcome(null);
  assert.equal(none.ok, false);
  assert.ok(none.lines[0].includes('ещё не выпущена'));
  assert.equal(none.link, undefined);
});

test('menuOpenWizard shows the dialog titled with the item and the beta link', () => {
  const g = loadGas({ ...TEST_ENV, WIZARD_DEPLOYMENT_ID: 'BETA1' });
  const shown = [];
  const out = () => ({ setWidth() { return this; }, setHeight() { return this; } });
  g.HtmlService = { createHtmlOutput: html => Object.assign(out(), { html }) };
  g.SpreadsheetApp = { getUi: () => ({ showModalDialog: (o, title) => shown.push({ html: o.html, title }) }) };
  g.menuOpenWizard();
  assert.equal(shown[0].title, 'Открыть новую версию (помощник)');
  assert.ok(shown[0].html.includes('https://script.google.com/macros/s/BETA1/exec?ui=wizard'));
  assert.ok(shown[0].html.includes('Открыть приложение'), 'explains the old version is still there');
});

test("people read «помощник», never «мастер» (the owner's word for the new version)", () => {
  for (const f of ['MenuInfo.js', 'Menu.js', 'Api.js', 'Wizard.html', 'WizardClient.html']) {
    const text = fs.readFileSync(path.resolve(import.meta.dirname, '../gas', f), 'utf8');
    assert.ok(!/мастер/i.test(text), f + ' says «мастер»');
  }
});
