import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas, plain } from './gas-context.mjs';

const g = loadGas();
const last = { date: '2026-11-20', month: '2026-11', cold: 289.303, hot: 95.028, day: 4983.49, night: 1923.67 };
const dec = { date: '2026-12-20', month: '2026-12', cold: 298.5, hot: 99.5, day: 5100.0, night: 1980.0 };
const typ = { cold: 9, hot: 4.5, day: 120, night: 55 };

test('consumptionOf rounds water to 3 and electricity to 2 decimals', () => {
  assert.deepEqual(plain(g.consumptionOf(last, dec)), { cold: 9.197, hot: 4.472, sewage: 13.669, day: 116.51, night: 56.33 });
});

test('validateReadings: lower than previous is an error naming both values', () => {
  const r = g.validateReadings(last, { ...dec, cold: 289.0 }, typ);
  assert.ok(r.errors.includes('ХВС: 289,000 меньше прошлого 289,303'), r.errors.join('; '));
});

test('validateReadings: date not after previous is an error', () => {
  const r = g.validateReadings(last, { ...dec, date: '2026-11-20' }, typ);
  assert.ok(r.errors.includes('Дата показаний не позже прошлых (20.11.2026)'), r.errors.join('; '));
});

test('validateReadings: missing value is an error', () => {
  const r = g.validateReadings(last, { ...dec, night: null }, typ);
  assert.ok(r.errors.includes('Не указано: Электричество ночь (T2)'), r.errors.join('; '));
});

test('validateReadings: unusually high consumption is a warning', () => {
  const r = g.validateReadings(last, { ...dec, cold: 320 }, typ);
  assert.deepEqual(plain(r.errors), []);
  assert.ok(r.warnings.includes('ХВС: расход 30,697 — больше обычного (≈9,000 в месяц)'), r.warnings.join('; '));
});

test('validateReadings: normal month has no errors or warnings', () => {
  const r = g.validateReadings(last, dec, typ);
  assert.deepEqual(plain(r), { errors: [], warnings: [] });
});

test('typicalMonthly is the median per-month consumption between consecutive sets', () => {
  const sets = [
    { month: '2026-01', cold: 0, hot: 0, day: 0, night: 0 },
    { month: '2026-02', cold: 10, hot: 4, day: 100, night: 50 },
    { month: '2026-04', cold: 30, hot: 12, day: 300, night: 150 },
    { month: '2026-05', cold: 50, hot: 30, day: 500, night: 300 },
  ];
  assert.deepEqual(plain(g.typicalMonthly(sets)), { cold: 10, hot: 4, day: 100, night: 50 });
});
