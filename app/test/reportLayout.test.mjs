import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas, plain } from './gas-context.mjs';

const g = loadGas();
const L = g.reportLayout(['2026-10', '2026-11'], ['2026-10', '2026-11']);

test('headers list every group with по ЕПД / арендатор and the totals', () => {
  const titles = plain(g.REPORT_GROUPS.map(x => x.title));
  titles.forEach(t => assert.ok(L.header1.includes(t), t));
  assert.equal(L.header1[0], 'Месяц');
  assert.equal(L.header2.filter(h => h === 'по ЕПД').length, g.REPORT_GROUPS.length + 1);
  assert.equal(L.header2.filter(h => h === 'арендатор').length, g.REPORT_GROUPS.length + 1);
  assert.ok(L.header2.includes('собственник'));
  assert.ok(L.header2.includes('доля арендатора'));
});

const row = L.rows.find(r => r[0] === '2026-11');
const colOf = (group, side) => 1 + 2 * g.REPORT_GROUPS.findIndex(x => x.title === group) + (side === 'tenant' ? 1 : 0);

test('bill-side heating formula', () => {
  assert.equal(row[colOf('Отопление', 'bill')], `=SUMIFS('ЕПД'!I:I,'ЕПД'!A:A,"2026-11",'ЕПД'!D:D,"Отопление")`);
});

test('tenant-side recalculation formula', () => {
  assert.equal(row[colOf('Перерасчёты', 'tenant')], `=SUMIFS('Начисления'!G:G,'Начисления'!B:B,"2026-11",'Начисления'!C:C,"Перерасчёты")`);
});

test('bill-side recalculation formula excludes insurance', () => {
  assert.equal(row[colOf('Перерасчёты', 'bill')], `=SUMIFS('ЕПД'!J:J,'ЕПД'!A:A,"2026-11",'ЕПД'!E:E,"<>страхование")`);
});

test('multi-article group sums one SUMIFS per article', () => {
  assert.equal(row[colOf('Электричество', 'tenant')],
    `=SUMIFS('Начисления'!G:G,'Начисления'!B:B,"2026-11",'Начисления'!C:C,"Электричество день")+SUMIFS('Начисления'!G:G,'Начисления'!B:B,"2026-11",'Начисления'!C:C,"Электричество ночь")`);
});

test('totals, owner and share reference the row (2026-11 is sheet row 4)', () => {
  const n = g.REPORT_GROUPS.length;
  const billTotal = row[1 + 2 * n];
  assert.equal(billTotal, '=' + Array.from({ length: n }, (_, i) => g.columnLetter(2 + 2 * i) + '4').join('+'));
  const R = g.columnLetter(2 + 2 * n);
  const S = g.columnLetter(3 + 2 * n);
  assert.equal(row[3 + 2 * n], `=IF(${R}4>0,${R}4-${S}4,"")`);
  assert.equal(row[4 + 2 * n], `=IF(AND(${R}4>0,${S}4<>0),${S}4/${R}4,"")`);
});

test('a year total row sums the months of that year', () => {
  const y = L.rows.find(r => r[0] === '2026');
  assert.equal(y[1], '=SUM(B3:B4)');
});

test('year share counts only months that have both a bill and tenant payments', () => {
  // Months before the first ЕПД have tenant charges but no bill: dividing all tenant charges
  // by the bills of fewer months gave shares above 100%.
  const n = g.REPORT_GROUPS.length;
  const R = g.columnLetter(2 + 2 * n);
  const S = g.columnLetter(3 + 2 * n);
  const y = L.rows.find(r => r[0] === '2026');
  assert.equal(y[3 + 2 * n], `=SUM(${g.columnLetter(4 + 2 * n)}3:${g.columnLetter(4 + 2 * n)}4)`);
  // A bill of a month with no tenant payments at all (before the tenant history) must not pull the share down.
  const where = `${R}3:${R}4,">0",${S}3:${S}4,"<>0"`;
  assert.equal(y[4 + 2 * n], `=IF(SUMIFS(${R}3:${R}4,${where})>0,SUMIFS(${S}3:${S}4,${where})/SUMIFS(${R}3:${R}4,${where}),"")`);
  assert.equal(y.length, L.header1.length);
});

// Months without a ЕПД: before the first one (history), and after the last one (the bill has not arrived yet).
// Sheet rows: 3 = 2026-09 (no ЕПД), 4 = 2026-10, 5 = 2026-11, 6 = 2026-12 (not yet), 7 = 2027-01 (not yet).
const G = g.reportLayout(['2026-09', '2026-10', '2026-11', '2026-12', '2027-01'], ['2026-10', '2026-11']);
const groups = g.REPORT_GROUPS.length;
const BILL = 1 + 2 * groups; // array indexes of the «Итого» columns
const TENANT = BILL + 1;
const OWNER = BILL + 2;
const SHARE = BILL + 3;
const rowOf = key => plain(G.rows.find(r => r[0] === key));
const billCells = r => Array.from({ length: groups }, (_, i) => r[1 + 2 * i]);

test('a month without a ЕПД has empty «по ЕПД» cells, not zeros, and keeps the tenant figures', () => {
  for (const month of ['2026-09', '2026-12']) {
    const r = rowOf(month);
    assert.deepEqual(billCells(r), Array(groups).fill(''), month);
    for (let i = 0; i < groups; i++) assert.match(r[2 + 2 * i], /^=SUMIFS\('Начисления'/, month);
    assert.match(r[TENANT], /^=C\d\+E\d/, month);
    assert.equal(r[OWNER], '', month);
    assert.equal(r[SHARE], '', month);
  }
});

test('only months after the last ЕПД say the bill is still to come', () => {
  assert.equal(rowOf('2026-09')[BILL], '');
  assert.equal(rowOf('2026-12')[BILL], 'ЕПД ещё нет');
  assert.match(rowOf('2026-11')[BILL], /^=B5\+D5/);
});

test('year totals of the tenant count only the months that have a ЕПД, so the year row adds up', () => {
  const y = rowOf('2026');
  const R = g.columnLetter(1 + BILL);
  for (const i of [...Array.from({ length: groups }, (_, k) => 2 + 2 * k), TENANT]) {
    const c = g.columnLetter(1 + i);
    assert.equal(y[i], `=SUMIF(${R}3:${R}6,">0",${c}3:${c}6)`);
  }
  assert.equal(y[1], '=SUM(B3:B6)');
  assert.equal(y[BILL], `=SUM(${R}3:${R}6)`);
  const T = g.columnLetter(1 + OWNER);
  assert.equal(y[OWNER], `=SUM(${T}3:${T}6)`);
});

test('a year with no ЕПД at all shows no totals', () => {
  const y = rowOf('2027');
  assert.equal(y[BILL], 'ЕПД ещё нет');
  assert.deepEqual(y.filter((_, i) => i !== 0 && i !== BILL), Array(G.header1.length - 2).fill(''));
});

// Report.js is an adapter; a recording stand-in for the sheet checks what it writes there.
test('rebuildReport tells the layout which months have a ЕПД', () => {
  const written = [];
  const any = () => new Proxy(function () {}, { get: () => () => any() });
  const range = (row, col) => {
    const r = new Proxy({}, {
      get: (_, name) => (...args) => {
        if (name === 'setValues') written.push({ row, col, values: plain(args[0]) });
        return r;
      },
    });
    return r;
  };
  const sheet = new Proxy({
    getCharts: () => [], getMaxRows: () => 100, getMaxColumns: () => 30, getRange: range, newChart: any,
  }, { get: (target, name) => target[name] || (() => undefined) });

  const ctx = loadGas();
  ctx.readRows_ = (_, key) => (key === 'bills' ? [['2026-11']] : [['2026-12-21', '2026-12']]);
  ctx.rebuildReport({ getSheetByName: () => sheet });

  const months = written.find(w => w.row === 3 && w.col === 1).values;
  assert.deepEqual(months.map(r => r[0]), ['2026-11', '2026-12']);
  assert.match(months[0][1], /^=SUMIFS\('ЕПД'/);
  assert.equal(months[1][1], '');
  assert.equal(months[1][BILL], 'ЕПД ещё нет');
});
