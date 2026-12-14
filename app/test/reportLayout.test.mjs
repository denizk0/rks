import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas, plain } from './gas-context.mjs';

const g = loadGas();
const L = g.reportLayout(['2026-10', '2026-11']);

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
  assert.equal(row[4 + 2 * n], `=IF(${R}4>0,${S}4/${R}4,"")`);
});

test('a year total row sums the months of that year', () => {
  const y = L.rows.find(r => r[0] === '2026');
  assert.equal(y[1], '=SUM(B3:B4)');
});

test('year share counts only months that have a bill, so it never compares unlike months', () => {
  // Months before the first ЕПД have tenant charges but no bill: dividing all tenant charges
  // by the bills of fewer months gave shares above 100%.
  const n = g.REPORT_GROUPS.length;
  const R = g.columnLetter(2 + 2 * n);
  const S = g.columnLetter(3 + 2 * n);
  const y = L.rows.find(r => r[0] === '2026');
  assert.equal(y[3 + 2 * n], `=SUM(${g.columnLetter(4 + 2 * n)}3:${g.columnLetter(4 + 2 * n)}4)`);
  assert.equal(y[4 + 2 * n], `=IF(SUM(${R}3:${R}4)>0,SUMIF(${R}3:${R}4,">0",${S}3:${S}4)/SUM(${R}3:${R}4),"")`);
  assert.equal(y.length, L.header1.length);
});
