import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { loadGas, BILLS_DIR, plain } from './gas-context.mjs';
import { pdfToItems } from '../tools/pdf-items.mjs';

const g = loadGas();
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 0.005, `${msg}: ${a} != ${b}`);
const sum = lines => lines.reduce((s, l) => s + l.amount, 0);

test('splitMonths', () => {
  assert.deepEqual(plain(g.splitMonths('2026-11', '2026-12')), ['2026-12']);
  assert.deepEqual(plain(g.splitMonths('2025-06', '2025-08')), ['2025-07', '2025-08']);
  assert.deepEqual(plain(g.splitMonths('2025-06', '2025-06')), ['2025-06']);
});

test('December invoice: meters go to the readings month, EPD items and recalcs to the EPD month', async () => {
  const nov = g.parseBill(await pdfToItems(path.join(BILLS_DIR, 'ЕПД Мск_long.pdf')));
  const last = { date: '2026-11-20', month: '2026-11', cold: 289.303, hot: 95.028, day: 4983.49, night: 1923.67 };
  const dec = { date: '2026-12-20', month: '2026-12', cold: 298.5, hot: 99.5, day: 5100.0, night: 1980.0 };
  const inv = g.computeInvoice({ bills: [nov], invoicedMonths: [], lastReadings: last },
    { date: '2026-12-21', readings: dec, recalcOverrides: {}, adjustment: { description: 'Перенос', amount: -100 } });
  const lines = g.invoiceCharges(inv);
  const byMonth = m => lines.filter(l => l.month === m);
  assert.equal(byMonth('2026-12').filter(l => l.article !== 'Корректировка').length, 5);
  assert.equal(byMonth('2026-11').length, 4);
  assert.deepEqual(plain(byMonth('2026-11').filter(l => l.article === 'Перерасчёты').map(l => l.note)).sort(), ['ВОДООТВЕДЕНИЕ ОДН', 'ХОЛОДНОЕ В/С ОДН']);
  const adj = lines.find(l => l.article === 'Корректировка');
  assert.equal(adj.month, '2026-12');
  assert.equal(adj.amount, -100);
  near(sum(lines), 5139.82, 'sum equals invoice total');
  assert.ok(lines.every(l => l.invoiceId === '2026-12-20'));
});

test('history chain splits by intermediate readings without rounding', () => {
  const chain = [
    { month: '2026-05', cold: 232.966, hot: 67.703, day: 4200.28, night: 1573.53 },
    { month: '2026-06', cold: 243.419, hot: 71.801, day: 4369.89, night: 1641.43 },
    { month: '2026-07', cold: 253.108, hot: 76.095, day: 4492.82, night: 1702.32 },
    { month: '2026-08', cold: 261.49, hot: 80.013, day: 4634.89, night: 1770.55 },
  ];
  const t = { cold: 55.51, hot: 55.51, sewage: 40.59, day: 8.24, night: 3.54 };
  const lines = g.chainCharges('2026-08-19', chain, t, false);
  near(lines.find(l => l.month === '2026-06' && l.article === 'ХВС').amount, 580.25, 'ХВС June');
  assert.ok(Math.abs(sum(lines) - 8202.784) < 0.001, `sum ${sum(lines)}`);
});

test('two months without intermediate readings are split equally, kopecks preserved', () => {
  const chain = [
    { month: '2026-10', cold: 0, hot: 0, day: 0, night: 0 },
    { month: '2026-12', cold: 10, hot: 0, day: 0, night: 0 },
  ];
  const t = { cold: 65.21, hot: 65.21, sewage: 48.1, day: 9.63, night: 4.33 };
  const cold = g.chainCharges('x', chain, t, true).filter(l => l.article === 'ХВС');
  assert.deepEqual(plain(cold.map(l => [l.month, l.amount])), [['2026-11', 326.05], ['2026-12', 326.05]]);
});

test('splitting keeps every kopeck: shares are rounded, the last month takes the remainder', () => {
  const chain = [
    { month: '2026-10', cold: 0, hot: 0, day: 0, night: 0 },
    { month: '2026-12', cold: 0.001, hot: 0, day: 0, night: 0 },
  ];
  const t = { cold: 10, hot: 1, sewage: 1, day: 1, night: 1 };
  const cold = g.chainCharges('x', chain, t, true).filter(l => l.article === 'ХВС');
  assert.deepEqual(plain(cold.map(l => l.amount)), [0.01, 0]);
});
