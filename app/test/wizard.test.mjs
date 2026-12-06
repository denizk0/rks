// Wizard server logic (WizardApi.js): what step 1 shows about a bill, the bill status in plain words,
// the wizard's start state and a saved invoice's HTML.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { billPath, loadGas, plain } from './gas-context.mjs';
import { pdfToItems } from '../tools/pdf-items.mjs';

const g = loadGas();
const nov = g.parseBill(await pdfToItems(billPath('2026-11')));
const last = { date: '2026-11-20', month: '2026-11', cold: 289.303, hot: 95.028, day: 4983.49, night: 1923.67 };
const settings = { hasKey: true, model: 'm', footer: '' };

test('wizardTariffs: the five meter tariffs in plain words with their units', () => {
  const t = plain(g.wizardTariffs(nov));
  assert.equal(t.month, '2026-11');
  assert.equal(t.monthText, 'ноябрь 2026');
  assert.deepEqual(t.meters.map(m => m.key), ['cold', 'hot', 'sewage', 'day', 'night']);
  assert.deepEqual(t.meters.map(m => m.tariff), [65.21, 65.21, 48.1, 9.63, 4.33]);
  assert.equal(t.meters[2].tariffText, '48,10');
  assert.equal(t.meters[0].label, 'Холодная вода');
  assert.equal(t.meters[0].unitText, '₽ за м³');
  assert.equal(t.meters[3].unitText, '₽ за кВт·ч');
});

test('wizardTariffs: heating and hot-water heating go into the invoice whole', () => {
  const t = plain(g.wizardTariffs(nov));
  // In the order of the bill: hot-water energy comes before heating in the November EPD.
  assert.deepEqual(t.whole.map(w => [w.label, w.amount]), [['Горячая вода — подогрев', 1001.04], ['Отопление', 1267.34]]);
  assert.equal(t.whole.find(w => w.label === 'Отопление').amountText, g.formatMoney(1267.34));
});

test('wizardTariffs: recalculations with their reasons, included by the default rule', () => {
  const t = plain(g.wizardTariffs(nov));
  assert.deepEqual(t.recalcs.map(r => [r.label, r.amountText, r.included]),
    [['ВОДООТВЕДЕНИЕ ОДН', '22,48', true], ['ХОЛОДНОЕ В/С ОДН', '34,22', true]]);
  assert.ok(t.recalcs.every(r => r.reason.includes('ПП №491')));
});

test('wizardTariffs: what the owner pays is listed apart, with its total', () => {
  const t = plain(g.wizardTariffs(nov));
  const labels = t.ownerOnly.map(o => o.label);
  assert.ok(labels.includes('ВЗНОС НА КАПИТАЛЬНЫЙ РЕМОНТ'));
  assert.ok(labels.includes('ДОБРОВОЛЬНОЕ СТРАХОВАНИЕ'));
  assert.ok(!labels.includes('ХОЛОДНОЕ В/С'));
  assert.ok(!labels.includes('ОТОПЛЕНИЕ'));
  const sum = nov.lines.filter(l => ['owner', 'odn', 'insurance', 'other'].includes(l.category))
    .reduce((s, l) => s + l.charged, 0);
  assert.equal(t.ownerTotalText, g.formatMoney(sum));
});

test('wizardTariffs: passed checks become one plain sentence, failed ones are listed', () => {
  const ok = plain(g.wizardTariffs(nov));
  assert.equal(ok.checkText, 'Квитанция прочитана, суммы сходятся.');
  assert.deepEqual(ok.problems, []);
  const bad = plain(g.wizardTariffs({ ...nov, checks: [{ ok: true, message: 'A' }, { ok: false, message: 'X' }] }));
  assert.equal(bad.checkText, null);
  assert.deepEqual(bad.problems, ['X']);
});

test('wizardTariffs: a bill read back from the sheet has no checks and claims none', () => {
  const stored = g.rowsToBills(g.billToRows(nov, ''))[0];
  const t = plain(g.wizardTariffs(stored));
  assert.equal(t.checkText, null);
  assert.deepEqual(t.problems, []);
  assert.deepEqual(t.meters.map(m => m.tariff), [65.21, 65.21, 48.1, 9.63, 4.33]);
});

test('wizardTariffs: a missing tariff shows a dash, not a crash', () => {
  const t = plain(g.wizardTariffs({ ...nov, lines: nov.lines.filter(l => l.article !== 'ХВС') }));
  assert.equal(t.meters[0].tariff, null);
  assert.equal(t.meters[0].tariffText, '—');
});

test('wizardBillStatus says in plain words whether the uploaded bill goes into the invoice', () => {
  const old = g.wizardBillStatus({ billable: false, invoiced: false, stored: false });
  assert.equal(old.usable, false);
  assert.ok(old.text.includes('только для справки'));
  const done = g.wizardBillStatus({ billable: true, invoiced: true, stored: true });
  assert.equal(done.usable, false);
  assert.ok(done.text.includes('уже вошла в счёт'));
  const stored = g.wizardBillStatus({ billable: true, invoiced: false, stored: true });
  assert.equal(stored.usable, true);
  assert.ok(stored.text.includes('уже загружена'));
  const fresh = g.wizardBillStatus({ billable: true, invoiced: false, stored: false });
  assert.equal(fresh.usable, true);
  assert.ok(fresh.text.startsWith('Новая квитанция'));
});

test('wizardStateFrom: the start state carries the latest bill tariffs and the invoice count', () => {
  const inv = { id: '2026-11-20', total: 1, from: '2026-10-20', to: '2026-11-20', billMonths: [] };
  const s = plain(g.wizardStateFrom({ bills: [nov], invoices: [inv], invoicedMonths: [], lastReadings: last, lastInvoice: inv }, settings));
  assert.equal(s.tariffs.month, '2026-11');
  assert.deepEqual(s.pendingMonths, ['2026-11']);
  assert.equal(s.latestBillMonth, '2026-11');
  assert.equal(s.firstBillableMonth, '2026-11');
  assert.equal(s.invoiceCount, 1);
  assert.deepEqual(s.lastReadings, last);
  assert.deepEqual(s.lastInvoice, { id: inv.id, total: 1, from: inv.from, to: inv.to });
  assert.deepEqual(s.settings, settings);
  const empty = plain(g.wizardStateFrom({ bills: [], invoices: [], invoicedMonths: [], lastReadings: null, lastInvoice: null }, settings));
  assert.equal(empty.tariffs, null);
  assert.equal(empty.latestBillMonth, null);
});

test('savedInvoiceHtml: an unknown invoice is an error, not an exception', () => {
  const st = { invoices: [] };
  assert.deepEqual(plain(g.savedInvoiceHtml(st, [], 'nope', '')), { errors: ['Счёт nope не найден'] });
});

test('apiWizardParseBill: a PDF that is not a bill gives an error and no tariffs', () => {
  const h = loadGas();
  h.openBook = () => ({});
  h.loadState = () => ({ bills: [], invoices: [], invoicedMonths: [], lastReadings: null });
  const res = plain(h.apiWizardParseBill([{ str: 'мусор', x: 0, y: 0, w: 1 }]));
  assert.ok(res.error);
  assert.equal(res.tariffs, undefined);
});

test('apiWizardParseBill: the tariffs used are those of the newest bill, other unbilled months are named', () => {
  const h = loadGas();
  const dec = { ...nov, month: '2026-12' };
  h.openBook = () => ({});
  h.loadState = () => ({ bills: [dec], invoices: [], invoicedMonths: [], lastReadings: null });
  h.parseBill = () => nov;
  const res = plain(h.apiWizardParseBill([]));
  assert.equal(res.tariffs.month, '2026-11');
  assert.equal(res.tariffsMonth, '2026-12');
  assert.deepEqual(res.otherPending, ['2026-12']);
  assert.equal(res.status.usable, true);
});
