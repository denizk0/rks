// Invoice rows that repeat for several months get a «Месяц год:» prefix (synthetic invoices; no local bills needed).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas, plain } from './gas-context.mjs';

const g = loadGas();

const invoice = (over = {}) => ({
  id: '2026-12-20', date: '2026-12-21', period: null, readingsMonth: null, tariffMonth: '2026-11',
  meterLines: [], billLines: [], recalcLines: [], extraLines: [], adjustment: null,
  billMonths: [], total: 0, warnings: [], ...over,
});
const heat = (month, amount) => ({ month, article: 'Отопление', amount });
const gvs = (month, amount) => ({ month, article: 'ГВС (энергия)', amount });
const recalc = (month, service, amount, included = true) => ({ key: month + '|' + service, month, service, reason: 'корректировка', amount, included });
const labels = v => [...v.billRows.map(r => r.label)];

test('rows of the same article for several months are prefixed with the month and year', () => {
  const v = g.invoiceView(invoice({
    billLines: [heat('2026-10', 517.39), gvs('2026-10', 671.72), heat('2026-11', 1267.34), gvs('2026-11', 1001.04)],
    billMonths: ['2026-10', '2026-11'],
  }), null, '');
  assert.deepEqual(labels(v), ['Октябрь 2026: Отопление', 'Октябрь 2026: Горячая вода — подогрев',
    'Ноябрь 2026: Отопление', 'Ноябрь 2026: Горячая вода — подогрев']);
  assert.deepEqual([...v.billRows.map(r => r.amountText)], [517.39, 671.72, 1267.34, 1001.04].map(g.formatMoney));
});

test('only the repeated labels are prefixed; a unique row keeps its plain name', () => {
  const v = g.invoiceView(invoice({
    billLines: [heat('2026-11', 1267.34), gvs('2026-10', 671.72), gvs('2026-11', 1001.04)],
    billMonths: ['2026-10', '2026-11'],
  }), null, '');
  assert.deepEqual(labels(v), ['Отопление', 'Октябрь 2026: Горячая вода — подогрев', 'Ноябрь 2026: Горячая вода — подогрев']);
});

test('the same recalculation in several months is prefixed; a switched-off one is not listed', () => {
  const v = g.invoiceView(invoice({
    recalcLines: [recalc('2026-05', 'ВОДООТВЕДЕНИЕ ОДН', 22.48), recalc('2026-06', 'ВОДООТВЕДЕНИЕ ОДН', 12.5),
      recalc('2026-06', 'ХОЛОДНОЕ В/С ОДН', 34.22, false), recalc('2026-06', 'ЭЛЕКТРОСНАБЖЕНИЕ ДЕНЬ ОДН', 4)],
    billMonths: ['2026-05', '2026-06'],
  }), null, '');
  assert.deepEqual(labels(v), [
    'Май 2026: Перерасчёт: ВОДООТВЕДЕНИЕ ОДН (корректировка)',
    'Июнь 2026: Перерасчёт: ВОДООТВЕДЕНИЕ ОДН (корректировка)',
    'Перерасчёт: ЭЛЕКТРОСНАБЖЕНИЕ ДЕНЬ ОДН (корректировка)']);
});

test('a single month has no prefixes, and two equal rows of one month stay as they are', () => {
  const one = g.invoiceView(invoice({ billLines: [heat('2026-11', 1267.34), gvs('2026-11', 1001.04)], billMonths: ['2026-11'] }), null, '');
  assert.deepEqual(labels(one), ['Отопление', 'Горячая вода — подогрев']);
  const twice = g.invoiceView(invoice({
    recalcLines: [recalc('2026-06', 'ТКО', 1), recalc('2026-06', 'ТКО', 2)], billMonths: ['2026-06'],
  }), null, '');
  assert.deepEqual(labels(twice), ['Перерасчёт: ТКО (корректировка)', 'Перерасчёт: ТКО (корректировка)']);
});

test('repeated extra lines (penalty in several months) are prefixed too', () => {
  const pen = month => ({ label: 'Повышающий коэффициент (просроченная поверка)', amount: 480.72, month });
  const v = g.invoiceView(invoice({ extraLines: [pen('2026-01'), pen('2026-02')], billMonths: ['2026-01', '2026-02'] }), null, '');
  assert.deepEqual(labels(v), ['Январь 2026: Повышающий коэффициент (просроченная поверка)',
    'Февраль 2026: Повышающий коэффициент (просроченная поверка)']);
});

test('the prefixed rows reach the HTML that becomes the PDF; the model rows carry only label and amount', () => {
  const v = g.invoiceView(invoice({ billLines: [heat('2026-10', 517.39), heat('2026-11', 1267.34)], billMonths: ['2026-10', '2026-11'] }), null, '');
  const html = g.invoiceHtml(v);
  assert.ok(html.includes('<td class="l">Октябрь 2026: Отопление</td>'));
  assert.ok(html.includes('<td class="l">Ноябрь 2026: Отопление</td>'));
  assert.deepEqual(plain(v.billRows[0]), { label: 'Октябрь 2026: Отопление', amountText: '517,39' });
});
