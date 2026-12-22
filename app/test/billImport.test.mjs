// «Старые квитанции»: ЕПД of past months are stored without readings and without an invoice, and a month the sheet
// already has is never touched. Synthetic bills, so these run without inbox/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas, plain } from './gas-context.mjs';

const bill = (month, checks = []) => ({
  month, columns: ['charged'], totals: { charged: 1234.5 }, recalcDetails: [], penalty: [], peni: { charged: 0 }, checks,
  lines: [{ section: 'коммунальные', service: 'ОТОПЛЕНИЕ', article: 'Отопление', category: 'tenant-bill',
    volume: 1, unit: 'Гкал', tariff: 1234.5, charged: 1234.5, recalc: 0, debt: 0, paid: 0, total: 1234.5 }],
});
const badSum = { code: 'sum-charged', level: 'error', ok: false, message: 'Сумма «Начислено» не сходится' };
const noTariff = { code: 'tariffs', level: 'error', ok: false, message: 'Нет тарифа: Электричество ночь' };

const g = loadGas();
const plan = (stored, parsed) => plain(g.planBillImport(stored, parsed));

test('a month the sheet already has is skipped', () => {
  const [a] = plan(['2025-05'], [{ name: 'a.pdf', bill: bill('2025-05') }]);
  assert.equal(a.status, 'exists');
  assert.equal(a.bill, undefined);
});

test('new months say whether they are reference only or go into the next invoice', () => {
  const [old, fresh] = plan([], [{ name: 'a.pdf', bill: bill('2025-05') }, { name: 'b.pdf', bill: bill('2026-12') }]);
  assert.deepEqual([old.status, old.text], ['new', 'новая — только для отчёта']);
  assert.deepEqual([fresh.status, fresh.text], ['new', 'новая — войдёт в следующий счёт']);
  assert.equal(old.monthText, 'май 2025');
  assert.equal(old.totalText, g.formatMoney(1234.5));
});

test('of two files for one month only the first good one is taken', () => {
  const r = plan([], [
    { name: 'broken.pdf', bill: bill('2025-05', [badSum]) },
    { name: 'good.pdf', bill: bill('2025-05') },
    { name: 'again.pdf', bill: bill('2025-05') },
  ]);
  assert.deepEqual(r.map(x => x.status), ['unreadable', 'new', 'duplicate']);
  assert.match(r[0].text, /не сходится/);
});

test('a file that is not a bill carries its reason', () => {
  const [a] = plan([], [{ name: 'x.pdf', error: 'В ЕПД не найдена таблица начислений' }]);
  assert.equal(a.status, 'unreadable');
  assert.match(a.text, /таблица начислений/);
});

test('a missing tariff matters only for a month that will be billed', () => {
  const r = plan([], [{ name: 'old.pdf', bill: bill('2025-05', [noTariff]) }, { name: 'new.pdf', bill: bill('2026-12', [noTariff]) }]);
  assert.deepEqual(r.map(x => x.status), ['new', 'unreadable']);
});

/** The save endpoint with every adapter replaced by a recorder. */
function saving(storedMonths, { failDriveFor } = {}) {
  const ctx = loadGas();
  const log = { drive: [], rows: [], report: 0, catalog: 0, released: 0 };
  ctx.LockService = { getScriptLock: () => ({ waitLock() {}, releaseLock() { log.released++; } }) };
  ctx.openBook = () => ({});
  ctx.loadState = () => ({ bills: storedMonths.map(month => ({ month })) });
  ctx.parseBill = items => bill(items[0]);
  ctx.rksRootFolder_ = () => ({});
  ctx.saveBillFile = (_, file) => {
    if (file.month === failDriveFor) throw new Error('Drive недоступен');
    log.drive.push(file.month);
    return 'https://drive/' + file.month;
  };
  ctx.appendRows_ = (_, key, rows) => log.rows.push(...plain(rows).map(r => [key, r[0], r[r.length - 1]]));
  ctx.rebuildReport = () => { log.report++; };
  ctx.rebuildCatalog = () => { log.catalog++; };
  const run = months => plain(ctx.apiSaveOldBills(months.map(m => ({ name: m + '.pdf', base64: 'eA==', items: [m] }))));
  return { run, log };
}

test('saving writes only the months the sheet lacks, then rebuilds the report once', () => {
  const { run, log } = saving(['2025-11']);
  const res = run(['2025-09', '2025-11', '2025-10']);
  assert.equal(res.saved, 2);
  assert.deepEqual(res.files.map(f => f.status), ['saved', 'exists', 'saved']);
  assert.deepEqual(log.drive, ['2025-09', '2025-10']);
  assert.deepEqual(log.rows, [['bills', '2025-09', 'https://drive/2025-09'], ['bills', '2025-10', 'https://drive/2025-10']]);
  assert.deepEqual([log.report, log.catalog, log.released], [1, 1, 1]);
});

test('nothing new: nothing is written and nothing is rebuilt', () => {
  const { run, log } = saving(['2025-11']);
  assert.equal(run(['2025-11']).saved, 0);
  assert.deepEqual([log.drive, log.rows, log.report, log.catalog], [[], [], 0, 0]);
});

test('one file that cannot be written does not stop the others', () => {
  const { run, log } = saving([], { failDriveFor: '2025-09' });
  const res = run(['2025-09', '2025-10']);
  assert.deepEqual(res.files.map(f => f.status), ['failed', 'saved']);
  assert.match(res.files[0].text, /Drive недоступен/);
  assert.deepEqual(log.rows.map(r => r[1]), ['2025-10']);
});
