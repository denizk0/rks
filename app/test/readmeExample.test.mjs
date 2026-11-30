// The worked example in README.md «Calculation algorithm» must stay true. Synthetic numbers, no real bills.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadGas } from './gas-context.mjs';

const g = loadGas();

const line = (article, tariff) => ({ article, tariff, charged: 0, recalc: 0, category: 'tenant-meter', service: article });

const bill = {
  month: '2026-11',
  lines: [
    line('ХВС', 50), line('ГВС (носитель)', 240), line('Водоотведение', 40),
    line('Электричество день', 8.1), line('Электричество ночь', 4.2),
    { article: 'Отопление', service: 'ОТОПЛЕНИЕ', tariff: 0, charged: 1500, recalc: 0, category: 'tenant-bill' },
    { article: 'ГВС (энергия)', service: 'ГОРЯЧЕЕ В/С (ЭНЕРГИЯ)', tariff: 0, charged: 450, recalc: 0, category: 'tenant-bill' },
    { article: 'ОДН', service: 'ХОЛОДНОЕ В/С ОДН', tariff: 0, charged: 0, recalc: 12.34, category: 'odn' },
    { article: 'Содержание', service: 'СОДЕРЖАНИЕ ЖИЛОГО ПОМЕЩЕНИЯ', tariff: 0, charged: 0, recalc: -50, category: 'owner' },
  ],
  recalcDetails: [],
};

const state = {
  bills: [bill],
  invoicedMonths: [],
  lastReadings: { date: '2026-10-20', month: '2026-10', cold: 150, hot: 80, day: 1000, night: 500 },
};
const input = {
  date: '2026-11-20',
  readings: { date: '2026-11-20', month: '2026-11', cold: 154.12, hot: 82.5, day: 1120.5, night: 540.25 },
  adjustment: { description: 'пример', amount: -100 },
};

test('README worked example: lines and total', () => {
  const inv = g.computeInvoice(state, input);
  const amounts = Object.fromEntries(inv.meterLines.map(l => [l.key, l.amount]));
  assert.deepEqual(amounts, { cold: 206, hot: 600, sewage: 264.8, day: 976.05, night: 169.05 });
  assert.equal(JSON.stringify(inv.billLines.map(l => [l.article, l.amount])), JSON.stringify([['Отопление', 1500], ['ГВС (энергия)', 450]]));
  const recalc = Object.fromEntries(inv.recalcLines.map(l => [l.service, l.included]));
  assert.equal(recalc['ХОЛОДНОЕ В/С ОДН'], true);
  assert.equal(recalc['СОДЕРЖАНИЕ ЖИЛОГО ПОМЕЩЕНИЯ'], false);
  assert.equal(inv.total, 4078.24);
});

test('README: switching a recalculation on changes the total by its amount', () => {
  const inv = g.computeInvoice(state, { ...input, recalcOverrides: { '2026-11|СОДЕРЖАНИЕ ЖИЛОГО ПОМЕЩЕНИЯ': true } });
  assert.equal(inv.total, 4028.24);
});
