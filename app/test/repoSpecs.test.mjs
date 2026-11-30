import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas } from './gas-context.mjs';

// Apps Script runs files in alphabetical order: Repo.js before Rows.js. Tab specs
// must be built lazily or their headers are undefined at load time.
test('tab specs resolve headers defined in another file', () => {
  const g = loadGas();
  const specs = g.tabSpecs_();
  assert.equal(specs.readings.headers.length, 9);
  assert.equal(specs.bills.headers.length, 15);
  assert.equal(specs.invoices.headers.length, 39);
  assert.equal(specs.charges.headers.length, 8);
});
