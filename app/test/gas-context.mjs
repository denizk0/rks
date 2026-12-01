// Loads every app/gas/*.js file into one vm context, the way Apps Script
// concatenates .gs files into a single global scope. Functions and `var`
// declarations become properties of the returned context.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const GAS_DIR = path.resolve(import.meta.dirname, '../gas');
// Env.js (generated from .env) is never loaded: tests get TEST_ENV, tools pass the real values.
const SKIP = new Set(['Spike.js', 'Secrets.js', 'Env.js', 'InboxManifest.js']);

export const TEST_ENV = Object.freeze({
  SPREADSHEET_ID: 'test-spreadsheet-id',
  WEBAPP_DEPLOYMENT_ID: 'test-deployment-id',
  COLD_METER_SERIAL: '00-000001',
  HOT_METER_SERIAL: '00-000002',
});

export function loadGas(env = TEST_ENV) {
  const ctx = vm.createContext({ console, ENV: { ...env } });
  const files = fs.readdirSync(GAS_DIR).filter(f => f.endsWith('.js') && !SKIP.has(f)).sort();
  for (const f of files) {
    vm.runInContext(fs.readFileSync(path.join(GAS_DIR, f), 'utf8'), ctx, { filename: f });
  }
  return ctx;
}

export const BILLS_DIR = path.resolve(import.meta.dirname, '../../inbox/bills');
export const READINGS_DIR = path.resolve(import.meta.dirname, '../../inbox/readings');

// Bills live in inbox/bills/<YYYY-MM-01>/<file>.pdf, photos in inbox/readings/<YYYY-MM-DD>/.
export function listPdfs(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...listPdfs(full));
    else if (e.name.toLowerCase().endsWith('.pdf')) out.push(full);
  }
  return out.sort();
}

export function billPath(month) {
  const files = listPdfs(path.join(BILLS_DIR, month + '-01'));
  if (files.length !== 1) throw new Error(`expected one EPD PDF for ${month}, found ${files.length}`);
  return files[0];
}

// Objects created inside the vm context have that realm's prototypes; strict
// deep equality against test-realm literals needs a plain copy first.
export const plain = x => JSON.parse(JSON.stringify(x));
