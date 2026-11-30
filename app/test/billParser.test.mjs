import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadGas, BILLS_DIR, plain } from './gas-context.mjs';
import { pdfToItems } from '../tools/pdf-items.mjs';

const g = loadGas();
const expected = JSON.parse(fs.readFileSync(new URL('./fixtures/bills-expected.json', import.meta.url), 'utf8'));
const ARTICLES = ['ХВС', 'ГВС (носитель)', 'Водоотведение', 'Электричество день', 'Электричество ночь'];
const lineOf = (bill, article) => bill.lines.find(l => l.article === article);
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 0.005, `${msg}: ${a} != ${b}`);

for (const e of expected) {
  test(`parseBill ${e.month} (${e.file})`, async () => {
    const bill = g.parseBill(await pdfToItems(path.join(BILLS_DIR, e.file)));
    assert.equal(bill.month, e.month);
    ARTICLES.forEach((a, i) => near(lineOf(bill, a).tariff, e.t[i], `tariff ${a}`));
    near(lineOf(bill, 'Отопление')?.charged ?? 0, e.heating, 'heating');
    near(lineOf(bill, 'ГВС (энергия)').charged, e.gvsEnergy, 'gvsEnergy');
    const got = plain(bill.recalcDetails.map(r => [r.service, r.amount])).sort();
    assert.deepEqual(got, [...e.recalcs].sort());
    near(bill.penalty[0].amount, e.penalty, 'penalty');
    near(bill.totals.charged, e.charged, 'totals.charged');
    near(bill.totals.recalc ?? 0, e.recalc, 'totals.recalc');
    assert.equal(bill.lines.filter(l => l.category !== 'insurance').length, e.lines);
    near(bill.peni.charged, e.peni, 'peni');
    const failed = plain(bill.checks.filter(c => !c.ok && c.level === 'error'));
    assert.deepEqual(failed, [], 'all error-level checks ok');
  });
}

test('the only warning across all 13 bills is the December 2025 cold-water volume printed by the EPD itself', async () => {
  const warnings = [];
  for (const e of expected) {
    const bill = g.parseBill(await pdfToItems(path.join(BILLS_DIR, e.file)));
    bill.checks.filter(c => !c.ok).forEach(c => warnings.push(`${e.month} ${c.code} ${c.level}`));
  }
  assert.deepEqual(warnings, ['2025-12 vol-x-tariff warning']);
});

const NOV = 'ЕПД Мск_long.pdf';

test('unknown service goes to other with a failed unknown-service check', async () => {
  const items = (await pdfToItems(path.join(BILLS_DIR, NOV)))
    .map(i => (i.str === 'ТО ГАЗОВОГО ОБОРУДОВАНИЯ' ? { ...i, str: 'ДОМОФОН' } : i));
  const bill = g.parseBill(items);
  const line = bill.lines.find(l => l.service === 'ДОМОФОН');
  assert.equal(line.category, 'other');
  assert.equal(line.article, 'Прочее');
  const check = bill.checks.find(c => c.code === 'unknown-service');
  assert.equal(check.ok, false);
});

test('a data row with an extra number throws bad-row', async () => {
  const items = await pdfToItems(path.join(BILLS_DIR, NOV));
  const heat = items.find(i => i.str === 'ОТОПЛЕНИЕ');
  items.push({ str: '1,00', x: 420, y: heat.y, w: 10 });
  assert.throws(() => g.parseBill(items), e => e.code === 'bad-row');
});

test('missing title throws no-month', async () => {
  const items = (await pdfToItems(path.join(BILLS_DIR, NOV))).filter(i => !/УСЛУГИ ЗА/.test(i.str));
  assert.throws(() => g.parseBill(items), e => e.code === 'no-month');
});
