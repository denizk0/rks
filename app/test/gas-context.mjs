// Loads every app/gas/*.js file into one vm context, the way Apps Script
// concatenates .gs files into a single global scope. Functions and `var`
// declarations become properties of the returned context.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const GAS_DIR = path.resolve(import.meta.dirname, '../gas');
const SKIP = new Set(['Spike.js', 'Secrets.js']);

export function loadGas() {
  const ctx = vm.createContext({ console });
  const files = fs.readdirSync(GAS_DIR).filter(f => f.endsWith('.js') && !SKIP.has(f)).sort();
  for (const f of files) {
    vm.runInContext(fs.readFileSync(path.join(GAS_DIR, f), 'utf8'), ctx, { filename: f });
  }
  return ctx;
}

export const BILLS_DIR = path.resolve(import.meta.dirname, '../../inbox/bills');

// Objects created inside the vm context have that realm's prototypes; strict
// deep equality against test-realm literals needs a plain copy first.
export const plain = x => JSON.parse(JSON.stringify(x));
