import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { loadGas, TEST_ENV } from './gas-context.mjs';
import { renderEnvFiles, GAS_KEYS } from '../tools/make-env.mjs';

const full = {
  SPREADSHEET_ID: 'sheet-1', SCRIPT_ID: 'script-1', WEBAPP_DEPLOYMENT_ID: 'AKfycb-dep', WIZARD_DEPLOYMENT_ID: 'AKfycb-wiz',
  COLD_METER_SERIAL: '11-111111', HOT_METER_SERIAL: '22-222222', GEMINI_API_KEY: 'secret-key',
};

test('env() returns ENV values and webAppUrl() builds the /exec link', () => {
  const g = loadGas();
  assert.equal(g.env('SPREADSHEET_ID'), TEST_ENV.SPREADSHEET_ID);
  assert.equal(g.webAppUrl(), `https://script.google.com/macros/s/${TEST_ENV.WEBAPP_DEPLOYMENT_ID}/exec`);
});

test('env() fails loudly, naming the key, when a value is missing', () => {
  const g = loadGas({});
  assert.throws(() => g.env('SPREADSHEET_ID'), /SPREADSHEET_ID.*npm run env/);
  assert.throws(() => g.meterPrompt(), /COLD_METER_SERIAL/);
});

test('the Gemini prompt carries the water meter serials from ENV', () => {
  const g = loadGas({ COLD_METER_SERIAL: '11-111111', HOT_METER_SERIAL: '22-222222' });
  const p = g.meterPrompt();
  assert.match(p, /"cold": cold-water meter ITELMA, serial 11-111111, BLUE/);
  assert.match(p, /"hot": hot-water meter ITELMA, serial 22-222222, RED/);
});

test('renderEnvFiles writes ENV for Apps Script and the clasp link, never the API key', () => {
  const out = renderEnvFiles(full);
  assert.deepEqual(out.missing, []);
  assert.deepEqual(out.warnings, []);
  const ctx = vm.createContext({});
  vm.runInContext(out.envJs, ctx);
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.ENV)),
    Object.fromEntries(GAS_KEYS.map(k => [k, full[k]])));
  assert.ok(!out.envJs.includes('secret-key'));
  const clasp = JSON.parse(out.claspJson);
  assert.equal(clasp.scriptId, 'script-1');
  assert.equal(clasp.parentId, 'sheet-1');
  assert.equal(clasp.rootDir, 'gas');
});

test('renderEnvFiles lists missing required keys; an empty deployment ID is only a warning', () => {
  assert.deepEqual(renderEnvFiles({ SPREADSHEET_ID: 'x' }).missing, ['SCRIPT_ID', 'COLD_METER_SERIAL', 'HOT_METER_SERIAL']);
  const out = renderEnvFiles({ ...full, WEBAPP_DEPLOYMENT_ID: '' });
  assert.deepEqual(out.missing, []);
  assert.equal(out.warnings.length, 1);
  assert.ok(!('WEBAPP_DEPLOYMENT_ID' in JSON.parse(out.envJs.slice(out.envJs.indexOf('{'), out.envJs.lastIndexOf('}') + 1))));
});

test('the wizard deployment ID goes to Env.js when set and is optional', () => {
  assert.ok(GAS_KEYS.includes('WIZARD_DEPLOYMENT_ID'));
  assert.ok(renderEnvFiles(full).envJs.includes('AKfycb-wiz'));
  const out = renderEnvFiles({ ...full, WIZARD_DEPLOYMENT_ID: '' });
  assert.deepEqual(out.missing, []);
  assert.deepEqual(out.warnings, []);
  assert.ok(!out.envJs.includes('WIZARD_DEPLOYMENT_ID'));
});
