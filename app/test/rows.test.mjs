import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { loadGas, BILLS_DIR, plain } from './gas-context.mjs';
import { pdfToItems } from '../tools/pdf-items.mjs';

const g = loadGas();
const nov = g.parseBill(await pdfToItems(path.join(BILLS_DIR, 'ЕПД Мск_long.pdf')));
const last = { date: '2026-11-20', month: '2026-11', cold: 289.303, hot: 95.028, day: 4983.49, night: 1923.67 };
const dec = { date: '2026-12-20', month: '2026-12', cold: 298.5, hot: 99.5, day: 5100.0, night: 1980.0 };
const input = { date: '2026-12-21', readings: dec, recalcOverrides: {}, adjustment: null };

test('header lengths', () => {
  assert.equal(g.READINGS_HEADERS.length, 9);
  assert.equal(g.BILLS_HEADERS.length, 15);
  assert.equal(g.INVOICES_HEADERS.length, 39);
  assert.equal(g.CHARGES_HEADERS.length, 8);
});

test('reading row round trip', () => {
  const r = { ...dec, source: 'приложение', photos: 'https://drive/x', comment: '' };
  assert.deepEqual(plain(g.rowToReading(g.readingToRow(r))), r);
});

test('charge row round trip', () => {
  const c = { invoiceId: '2026-12-20', month: '2026-12', article: 'ХВС', volume: 9.197, unit: 'м³', tariff: 65.21, amount: 599.74, note: '' };
  assert.deepEqual(plain(g.rowToCharge(g.chargeToRow(c))), c);
});

test('billToRows: 16 services + insurance + penalty row', () => {
  const rows = g.billToRows(nov, 'ЕПД Мск_long.pdf');
  assert.equal(rows.length, 18);
  const pen = rows.find(r => r[4] === 'штраф');
  assert.equal(pen[8], 564.72);
  assert.equal(pen[3], 'Штраф за поверку');
  assert.equal(pen[0], '2026-11');
});

test('rowsToBills gives a bill computeInvoice accepts with the same result', () => {
  const back = g.rowsToBills(g.billToRows(nov, 'f.pdf'));
  assert.equal(back.length, 1);
  const inv = g.computeInvoice({ bills: back, invoicedMonths: [], lastReadings: last }, input);
  assert.equal(inv.total, 5239.82);
  assert.equal(back[0].penalty[0].amount, 564.72);
});

test('invoice row round trip keeps amounts, EPD months and total', () => {
  const inv = g.computeInvoice({ bills: [nov], invoicedMonths: [], lastReadings: last }, input);
  const row = g.invoiceToRow(inv, { rent: '', breakdown: '', comment: '', pdf: '' });
  assert.equal(row.length, 39);
  assert.equal(row[0], '2026-12-20');
  const s = g.rowToInvoiceSummary(row);
  assert.deepEqual(plain(['cold', 'hot', 'sewage', 'day', 'night'].map(k => s.meter[k].amount)), [599.74, 291.62, 657.48, 1121.99, 243.91]);
  assert.deepEqual(plain(s.billMonths), ['2026-11']);
  assert.equal(s.total, 5239.82);
  assert.equal(s.heating, 1267.34);
  assert.equal(s.gvsEnergy, 1001.04);
  assert.equal(s.recalcs, 56.7);
});
