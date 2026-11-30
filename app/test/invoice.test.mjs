import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { loadGas, BILLS_DIR, plain } from './gas-context.mjs';
import { pdfToItems } from '../tools/pdf-items.mjs';

const g = loadGas();
const nov = g.parseBill(await pdfToItems(path.join(BILLS_DIR, 'ЕПД Мск_long.pdf')));
const oct = g.parseBill(await pdfToItems(path.join(BILLS_DIR, 'ЕПД Мск_long (1).pdf')));
const invoiced = ['2025-11', '2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10'];
const last = { date: '2026-11-20', month: '2026-11', cold: 289.303, hot: 95.028, day: 4983.49, night: 1923.67 };
const dec = { date: '2026-12-20', month: '2026-12', cold: 298.5, hot: 99.5, day: 5100.0, night: 1980.0 };
const state = { bills: [oct, nov], invoicedMonths: invoiced, lastReadings: last };
const base = { date: '2026-12-21', readings: dec, recalcOverrides: {}, adjustment: null };

test('December invoice: meters by tenant readings, heating and hot-water energy from the November EPD', () => {
  const inv = g.computeInvoice(state, base);
  assert.deepEqual(plain(inv.meterLines.map(l => l.amount)), [599.74, 291.62, 657.48, 1121.99, 243.91]);
  assert.deepEqual(plain(inv.billLines), [
    { month: '2026-11', article: 'Отопление', amount: 1267.34 },
    { month: '2026-11', article: 'ГВС (энергия)', amount: 1001.04 },
  ]);
  assert.equal(inv.recalcLines.length, 2);
  assert.ok(inv.recalcLines.every(r => r.included));
  assert.equal(inv.total, 5239.82);
  assert.equal(inv.id, '2026-12-20');
  assert.equal(inv.tariffMonth, '2026-11');
  assert.deepEqual(plain(inv.billMonths), ['2026-11']);
});

test('bill-only invoice has no meter lines and is dated by the invoice date', () => {
  const inv = g.computeInvoice(state, { ...base, readings: null });
  assert.equal(inv.meterLines.length, 0);
  assert.equal(inv.total, 2325.08);
  assert.equal(inv.id, '2026-12-21');
});

test('a recalculation switched off is kept but not charged', () => {
  const inv = g.computeInvoice(state, { ...base, recalcOverrides: { '2026-11|ХОЛОДНОЕ В/С ОДН': false } });
  assert.equal(inv.total, 5205.6);
  assert.equal(inv.recalcLines.find(r => r.key === '2026-11|ХОЛОДНОЕ В/С ОДН').included, false);
});

test('manual adjustment is added to the total', () => {
  const inv = g.computeInvoice(state, { ...base, adjustment: { description: 'Перенос', amount: -100 } });
  assert.equal(inv.total, 5139.82);
});

test('pendingBills skips invoiced months and months before FIRST_BILLABLE_MONTH', () => {
  assert.deepEqual(plain(g.pendingBills([oct, nov], invoiced).map(b => b.month)), ['2026-11']);
  assert.deepEqual(plain(g.pendingBills([oct], []).map(b => b.month)), []);
});

test('nothing to invoice throws', () => {
  const s = { ...state, invoicedMonths: [...invoiced, '2026-11'] };
  assert.throws(() => g.computeInvoice(s, { ...base, readings: null }), { message: 'Нечего выставлять: нет новых показаний и невыставленных ЕПД' });
});

test('no EPD at all throws', () => {
  assert.throws(() => g.computeInvoice({ ...state, bills: [] }, base), { message: 'Нет ЕПД для тарифов' });
});

test('recalculation on a tenant-metered service is listed but off by default', () => {
  const synth = {
    month: '2026-12',
    lines: [
      ['ХОЛОДНОЕ В/С', 65.21, 10], ['ГОРЯЧЕЕ В/С (НОСИТЕЛЬ)', 65.21, 0], ['ВОДООТВЕДЕНИЕ', 48.1, 0],
      ['ЭЛЕКТРИЧЕСТВО ДЕНЬ ДВУХТАРИФНЫЙ ПУ (Д1)', 9.63, 0], ['ЭЛЕКТРИЧЕСТВО НОЧЬ ДВУХТАРИФНЫЙ ПУ (Д1)', 4.33, 0],
    ].map(([service, tariff, recalc]) => ({ service, tariff, recalc, charged: 0, ...g.classifyService(service) })),
    recalcDetails: [{ service: 'ХОЛОДНОЕ В/С', reason: 'Перерасчёт по нормативу', amount: 10 }],
  };
  const inv = g.computeInvoice({ ...state, bills: [nov, synth] }, base);
  const line = inv.recalcLines.find(r => r.key === '2026-12|ХОЛОДНОЕ В/С');
  assert.equal(line.included, false);
  assert.equal(line.reason, 'Перерасчёт по нормативу');
});
