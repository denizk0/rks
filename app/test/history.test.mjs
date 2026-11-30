import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadGas, BILLS_DIR } from './gas-context.mjs';
import { buildHistory } from '../tools/build-history.mjs';

const g = loadGas();
const sourcePath = path.resolve(import.meta.dirname, '../data/history-source.json');
const source = JSON.parse(fs.readFileSync(sourcePath, 'utf8'));
const data = await buildHistory({ sourcePath, billsDir: BILLS_DIR });
const col = name => g.INVOICES_HEADERS.indexOf(name);

test('17 reading sets', () => assert.equal(data.readings.length, 17));

test('12 invoices with totals equal to the old sheet', () => {
  assert.equal(data.invoices.length, 12);
  source.invoices.forEach((inv, i) => {
    const got = data.invoices[i][col('Итого ЖКУ')];
    assert.ok(Math.abs(got - inv.expected) < 0.006, `${inv.to}: ${got} vs ${inv.expected}`);
    assert.equal(data.invoices[i][col('ID')], inv.to);
  });
});

test('charges per invoice equal the invoice total minus payment carry-overs', () => {
  source.invoices.forEach(inv => {
    const pay = inv.adj.filter(a => a[1] === 'payment').reduce((s, a) => s + a[0], 0);
    const sum = data.charges.filter(r => r[0] === inv.to).reduce((s, r) => s + r[6], 0);
    assert.ok(Math.abs(sum - (inv.expected - pay)) < 0.006, `${inv.to}: ${sum} vs ${inv.expected - pay}`);
  });
  const mar = data.charges.filter(r => r[0] === '2026-03-21').reduce((s, r) => s + r[6], 0);
  assert.ok(Math.abs(mar - 4958.23) < 0.006);
});

test('EPD rows: services + insurance + penalties + late fees of 13 bills', () => {
  assert.equal(data.bills.length, 233);
});

test('monthly summary matches the hand-checked months', () => {
  const s = g.monthlySummary(data.bills, data.charges);
  const near = (a, b, m) => assert.ok(Math.abs(a - b) < 0.01, `${m}: ${a} vs ${b}`);
  near(s['2026-04'].bill, 6809.80, '2026-04 bill'); near(s['2026-04'].tenant, 4455.15, '2026-04 tenant');
  near(s['2026-11'].bill, 9771.94, '2026-11 bill'); near(s['2026-11'].tenant, 3320.44, '2026-11 tenant');
  near(s['2025-07'].bill, 0, '2025-07 bill'); near(s['2025-07'].tenant, 2183.69, '2025-07 tenant');
  near(s['2026-01'].tenant, 3689.63, '2026-01 tenant');
});
