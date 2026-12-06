// npm run deploy:beta: what must be in place before `clasp push -f` (which deletes remote files missing locally)
// and which deployment it moves (the wizard's own, never the main one).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { betaPreflight, betaUrl } from '../tools/deploy-beta.mjs';

const env = { WEBAPP_DEPLOYMENT_ID: 'AKfycb-main', WIZARD_DEPLOYMENT_ID: 'AKfycb-wiz' };
const files = ['gas/Env.js', 'gas/HistoryData.js', 'gas/InboxManifest.js'];

test('everything in place: no errors', () => {
  assert.deepEqual(betaPreflight(env, files), []);
});

test('no wizard deployment yet: says how to create it', () => {
  const errors = betaPreflight({ ...env, WIZARD_DEPLOYMENT_ID: '' }, files);
  assert.equal(errors.length, 1);
  assert.ok(errors[0].includes('clasp create-deployment -d "RKS помощник (бета)"'));
});

test('a malformed ID is refused', () => {
  const errors = betaPreflight({ ...env, WIZARD_DEPLOYMENT_ID: 'AKfycb wiz; rm' }, files);
  assert.equal(errors.length, 1);
  assert.ok(errors[0].includes('WIZARD_DEPLOYMENT_ID'));
});

test('the main deployment is never the beta one', () => {
  const errors = betaPreflight({ ...env, WIZARD_DEPLOYMENT_ID: 'AKfycb-main' }, files);
  assert.equal(errors.length, 1);
  assert.ok(errors[0].includes('совпадает с основной'));
});

test('generated files that push -f would delete in Apps Script stop the deploy, naming the command', () => {
  const noHistory = betaPreflight(env, ['gas/Env.js', 'gas/InboxManifest.js']);
  assert.equal(noHistory.length, 1);
  assert.ok(noHistory[0].includes('npm run history'));
  const noInbox = betaPreflight(env, ['gas/Env.js', 'gas/HistoryData.js']);
  assert.equal(noInbox.length, 1);
  assert.ok(noInbox[0].includes('npm run inbox'));
});

test('betaUrl opens the wizard on the beta deployment', () => {
  assert.equal(betaUrl('X'), 'https://script.google.com/macros/s/X/exec?ui=wizard');
});
