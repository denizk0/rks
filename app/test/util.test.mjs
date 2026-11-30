import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas } from './gas-context.mjs';

const g = loadGas();

test('round2 rounds half away from zero to kopecks', () => {
  assert.equal(g.round2(1813.68573), 1813.69);
  assert.equal(g.round2(0.125), 0.13);
  assert.equal(g.round2(-2.775), -2.78);
});

test('parseRuNumber reads money, dotted and comma decimals', () => {
  assert.equal(g.parseRuNumber('1 962,40'), 1962.4);
  assert.equal(g.parseRuNumber('0.082716'), 0.082716);
  assert.equal(g.parseRuNumber('289,303'), 289.303);
  assert.equal(g.parseRuNumber('-0,96'), -0.96);
  assert.ok(isNaN(g.parseRuNumber('куб. м.')));
});

test('formatMoney and formatQty use NBSP thousands and decimal comma', () => {
  assert.equal(g.formatMoney(5239.82), '5 239,82');
  assert.equal(g.formatQty(9.197, 3), '9,197');
});

test('month helpers', () => {
  assert.equal(g.monthOf('2026-12-20'), '2026-12');
  assert.equal(g.addMonths('2026-11', 2), '2027-01');
  assert.equal(g.monthDiff('2026-08', '2026-11'), 3);
  assert.equal(g.monthNameRu('2026-11'), 'ноябрь 2026');
  assert.equal(g.formatDateRu('2026-11-20'), '20.11.2026');
});
