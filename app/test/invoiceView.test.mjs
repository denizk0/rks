import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { BILLS_DIR, billPath, loadGas, plain } from './gas-context.mjs';
import { pdfToItems } from '../tools/pdf-items.mjs';
import { buildHistory } from '../tools/build-history.mjs';

const g = loadGas();
const nov = g.parseBill(await pdfToItems(billPath('2026-11')));
const history = await buildHistory({ sourcePath: path.resolve(import.meta.dirname, '../data/history-source.json'), billsDir: BILLS_DIR });
const prev = g.rowToInvoiceSummary(history.invoices.find(r => r[0] === '2026-11-20'));
const last = { date: '2026-11-20', month: '2026-11', cold: 289.303, hot: 95.028, day: 4983.49, night: 1923.67 };
const dec = { date: '2026-12-20', month: '2026-12', cold: 298.5, hot: 99.5, day: 5100.0, night: 1980.0 };
const state = { bills: [nov], invoicedMonths: [], lastReadings: last };

test('December invoice view with the previous (3-month) invoice for comparison', () => {
  const inv = g.computeInvoice(state, { date: '2026-12-21', readings: dec, recalcOverrides: {}, adjustment: null });
  const v = g.invoiceView(inv, prev, '');
  assert.equal(v.title, 'Счёт за коммунальные услуги');
  assert.equal(v.subtitle, 'Показания с 20.11.2026 по 20.12.2026');
  assert.equal(v.dateText, 'Дата: 21.12.2026');
  assert.deepEqual(plain(v.meterRows[0]), {
    label: 'Холодная вода (ХВС), м³', prevText: '289,303', currText: '298,500', consumptionText: '9,197',
    tariffText: '65,21', amountText: '599,74', prevConsumptionText: '27,813 (≈9,271/мес)', prevAmountText: '1 813,69',
  });
  assert.deepEqual(plain(v.meterRows.map(r => r.label)), ['Холодная вода (ХВС), м³', 'Горячая вода (ГВС), м³',
    'Водоотведение (ХВС + ГВС), м³', 'Электричество день (T1), кВт·ч', 'Электричество ночь (T2), кВт·ч']);
  const sewage = v.meterRows[2];
  assert.equal(sewage.consumptionText, '13,669');
  assert.equal(sewage.prevText, '');
  assert.equal(v.billTitle, 'По квитанции ЕПД за ноябрь 2026');
  assert.deepEqual(plain(v.billRows), [
    { label: 'Отопление', amountText: '1 267,34' },
    { label: 'Горячая вода — подогрев', amountText: '1 001,04' },
    { label: 'Перерасчёт: ВОДООТВЕДЕНИЕ ОДН (Ежегодная корректировка согласно ПП №491)', amountText: '22,48' },
    { label: 'Перерасчёт: ХОЛОДНОЕ В/С ОДН (Ежегодная корректировка согласно ПП №491)', amountText: '34,22' },
  ]);
  assert.equal(v.adjustmentRow, null);
  assert.equal(v.totalText, '5 239,82 ₽');
  assert.equal(v.prevTotalText, 'Прошлый счёт (19.08.2026–20.11.2026): 10 650,04 ₽');
  assert.deepEqual(plain(v.notes), ['Тарифы — по ЕПД за ноябрь 2026.', 'Водоотведение = ХВС + ГВС.']);
});

test('bill-only invoice view has no meter rows', () => {
  const inv = g.computeInvoice(state, { date: '2026-12-21', readings: null, recalcOverrides: {}, adjustment: null });
  const v = g.invoiceView(inv, prev, '');
  assert.equal(v.subtitle, 'По ЕПД за ноябрь 2026');
  assert.equal(v.meterRows.length, 0);
  assert.equal(v.totalText, '2 325,08 ₽');
});

test('switched-off recalculation is not listed; adjustment and footer are shown', () => {
  const inv = g.computeInvoice(state, { date: '2026-12-21', readings: dec,
    recalcOverrides: { '2026-11|ХОЛОДНОЕ В/С ОДН': false }, adjustment: { description: 'Перенос с прошлого месяца', amount: -100 } });
  const v = g.invoiceView(inv, null, 'Оплата переводом по номеру телефона');
  assert.ok(!v.billRows.some(r => r.label.includes('ХОЛОДНОЕ В/С ОДН')));
  assert.deepEqual(plain(v.adjustmentRow), { label: 'Перенос с прошлого месяца', amountText: '-100,00' });
  assert.equal(v.footer, 'Оплата переводом по номеру телефона');
  assert.equal(v.prevTotalText, '');
  assert.equal(v.meterRows[0].prevConsumptionText, '');
});

test('invoiceHtml escapes text and contains the total', () => {
  const inv = g.computeInvoice(state, { date: '2026-12-21', readings: dec, recalcOverrides: {}, adjustment: { description: '<b>x</b>', amount: 1 } });
  const html = g.invoiceHtml(g.invoiceView(inv, prev, ''));
  assert.ok(html.includes('5 240,82 ₽'));
  assert.ok(html.includes('&lt;b&gt;x&lt;/b&gt;'));
  assert.ok(!html.includes('<b>x</b>'));
});

test('invoiceMonth: month of the closing readings, else the last EPD month', () => {
  const withReadings = g.computeInvoice(state, { date: '2026-12-21', readings: dec, recalcOverrides: {}, adjustment: null });
  const billOnly = g.computeInvoice(state, { date: '2026-12-21', readings: null, recalcOverrides: {}, adjustment: null });
  assert.equal(g.invoiceMonth(withReadings), '2026-12');
  assert.equal(g.invoiceMonth(billOnly), '2026-11');
});

test('the view states the invoice month explicitly', () => {
  const inv = g.computeInvoice(state, { date: '2026-12-21', readings: dec, recalcOverrides: {}, adjustment: null });
  assert.equal(g.invoiceView(inv, prev, '').monthText, 'за декабрь 2026');
  const billOnly = g.computeInvoice(state, { date: '2026-12-21', readings: null, recalcOverrides: {}, adjustment: null });
  assert.equal(g.invoiceView(billOnly, prev, '').monthText, 'за ноябрь 2026');
  assert.ok(g.invoiceHtml(g.invoiceView(inv, prev, '')).includes('за декабрь 2026'));
});

const summaryOf = id => g.rowToInvoiceSummary(history.invoices.find(r => r[0] === id));
const chargesOf = id => history.charges.filter(r => r[0] === id).map(g.rowToCharge);

test('a historical invoice is rebuilt from sheet rows with its original total', () => {
  const inv = g.invoiceFromRecords(summaryOf('2026-03-21'), chargesOf('2026-03-21'));
  assert.equal(inv.total, 5353.94);
  assert.deepEqual(plain(inv.billLines), [
    { month: '2026-02', article: 'Отопление', amount: 1118.55 },
    { month: '2026-02', article: 'ГВС (энергия)', amount: 444.8 },
  ]);
  assert.deepEqual(plain(inv.recalcLines.map(r => [r.month, r.amount, r.included])), [['2026-02', 524.58, true]]);
  assert.deepEqual(plain(inv.extraLines), [{ label: 'Повышающий коэффициент (просроченная поверка)', amount: 480.72, month: '2026-02' }]);
  assert.deepEqual(plain(inv.adjustment), { description: 'Корректировка', amount: 395.71 });
  const v = g.invoiceView(inv, summaryOf('2026-02-21'), '');
  assert.equal(v.totalText, '5 353,94 ₽');
  assert.equal(v.monthText, 'за март 2026');
  assert.equal(v.meterRows.length, 5);
  assert.ok(v.billRows.some(r => r.label === 'Повышающий коэффициент (просроченная поверка)' && r.amountText === '480,72'));
});

test('a summer quarterly invoice lists hot-water energy and recalculations per month', () => {
  const inv = g.invoiceFromRecords(summaryOf('2026-08-19'), chargesOf('2026-08-19'));
  assert.deepEqual(plain(inv.billLines.map(l => l.month)), ['2026-06', '2026-07', '2026-08']);
  assert.deepEqual(plain(inv.recalcLines.map(l => l.month)), ['2026-05', '2026-06', '2026-07', '2026-08']);
  assert.equal(inv.total, 10678.46);
  const monthly = g.invoiceView(inv, null, '');
  assert.deepEqual([...monthly.billRows.slice(0, 3).map(r => r.label)],
    ['Июнь 2026: Горячая вода — подогрев', 'Июль 2026: Горячая вода — подогрев', 'Август 2026: Горячая вода — подогрев']);
  assert.ok(monthly.billRows.slice(3).every(r => /^(Май|Июнь|Июль|Август) 2026: Перерасчёт/.test(r.label)));
  assert.equal(g.invoiceView(inv, null, '').totalText,'10 678,46 ₽');
});

const allSummaries = history.invoices.map(g.rowToInvoiceSummary);

test('past invoices are listed newest first with month, period and total', () => {
  const list = g.pastInvoices(allSummaries);
  assert.equal(list.length, 12);
  assert.deepEqual(plain(list[0]), { id: '2026-11-20', month: '2026-11', title: 'за ноябрь 2026', period: '19.08.2026–20.11.2026', totalText: '10 650,04 ₽', pdf: '' });
  assert.equal(list[11].id, '2025-06-15');
});

test('previousSummary finds the invoice just before', () => {
  assert.equal(g.previousSummary(allSummaries, '2026-03-21').id, '2026-02-21');
  assert.equal(g.previousSummary(allSummaries, '2025-06-15'), null);
});
