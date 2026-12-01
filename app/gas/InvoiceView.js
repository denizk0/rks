// Tenant invoice: view model and HTML (pure). The same HTML is the page preview and the PDF.

var INVOICE_ROW_LABELS = {
  cold: 'Холодная вода (ХВС), м³',
  hot: 'Горячая вода (ГВС), м³',
  sewage: 'Водоотведение (ХВС + ГВС), м³',
  day: 'Электричество день (T1), кВт·ч',
  night: 'Электричество ночь (T2), кВт·ч',
};
var INVOICE_ROW_DECIMALS = { cold: 3, hot: 3, sewage: 3, day: 2, night: 2 };
var INVOICE_BILL_LABELS = { 'Отопление': 'Отопление', 'ГВС (энергия)': 'Горячая вода — подогрев' };

function monthsOfPeriod_(from, to) {
  if (!from || !to) return 1;
  return Math.max(1, monthDiff(monthOf(from), monthOf(to)));
}

/**
 * Rows of the bill table, {label, amountText, month?}. When the same label comes up for more than one month
 * (heating of two EPD months, the same recalculation in two months…), every row of that label gets the month
 * in front, «Ноябрь 2026: Отопление», so the rows can be told apart. Unique labels stay as they are.
 * The result has only {label, amountText}.
 */
function prefixRepeatedLabels_(rows) {
  var monthsOf = {};
  rows.forEach(function (r) {
    var list = monthsOf[r.label] || (monthsOf[r.label] = []);
    if (r.month && list.indexOf(r.month) < 0) list.push(r.month);
  });
  return rows.map(function (r) {
    if (!r.month || monthsOf[r.label].length < 2) return { label: r.label, amountText: r.amountText };
    var name = monthNameRu(r.month);
    return { label: name.charAt(0).toUpperCase() + name.slice(1) + ': ' + r.label, amountText: r.amountText };
  });
}

function invoiceView(invoice, prev, footer) {
  var prevMonths = prev ? monthsOfPeriod_(prev.from, prev.to) : 1;
  var meterRows = invoice.meterLines.map(function (l) {
    var d = INVOICE_ROW_DECIMALS[l.key];
    var p = prev && prev.meter && prev.meter[l.key];
    var prevConsumption = '';
    if (p && p.consumption !== null && p.consumption !== undefined) {
      prevConsumption = formatQty(p.consumption, d);
      if (prevMonths > 1) prevConsumption += ' (≈' + formatQty(p.consumption / prevMonths, d) + '/мес)';
    }
    return {
      label: INVOICE_ROW_LABELS[l.key],
      prevText: l.prev === null || l.prev === undefined ? '' : formatQty(l.prev, d),
      currText: l.curr === null || l.curr === undefined ? '' : formatQty(l.curr, d),
      consumptionText: formatQty(l.consumption, d),
      tariffText: formatMoney(l.tariff),
      amountText: formatMoney(l.amount),
      prevConsumptionText: prevConsumption,
      prevAmountText: p && p.amount !== null && p.amount !== undefined ? formatMoney(p.amount) : '',
    };
  });

  var billRows = invoice.billLines.map(function (l) {
    return { label: INVOICE_BILL_LABELS[l.article] || l.article, amountText: formatMoney(l.amount), month: l.month };
  });
  invoice.recalcLines.forEach(function (r) {
    if (!r.included) return;
    billRows.push({ label: 'Перерасчёт: ' + r.service + (r.reason ? ' (' + r.reason + ')' : ''), amountText: formatMoney(r.amount), month: r.month });
  });
  (invoice.extraLines || []).forEach(function (x) {
    billRows.push({ label: x.label, amountText: formatMoney(x.amount), month: x.month });
  });
  billRows = prefixRepeatedLabels_(billRows);
  var monthKeys = invoice.billMonths.length ? invoice.billMonths : [];
  if (!monthKeys.length) {
    invoice.billLines.concat(invoice.recalcLines).forEach(function (l) { if (monthKeys.indexOf(l.month) < 0) monthKeys.push(l.month); });
  }
  var months = monthKeys.map(monthNameRu);
  var billTitle = !billRows.length ? '' : (months.length > 1 ? 'По квитанциям ЕПД за ' : 'По квитанции ЕПД за ') + months.join(', ');

  var notes = [];
  if (meterRows.length) {
    if (invoice.tariffMonth) notes.push('Тарифы — по ЕПД за ' + monthNameRu(invoice.tariffMonth) + '.');
    notes.push('Водоотведение = ХВС + ГВС.');
  }

  return {
    title: 'Счёт за коммунальные услуги',
    monthText: 'за ' + monthNameRu(invoiceMonth(invoice)),
    subtitle: invoice.period
      ? 'Показания с ' + formatDateRu(invoice.period.from) + ' по ' + formatDateRu(invoice.period.to)
      : 'По ЕПД за ' + months.join(', '),
    dateText: 'Дата: ' + formatDateRu(invoice.date),
    meterRows: meterRows,
    billTitle: billTitle,
    billRows: billRows,
    adjustmentRow: invoice.adjustment ? { label: invoice.adjustment.description, amountText: formatMoney(invoice.adjustment.amount) } : null,
    totalText: formatMoney(invoice.total) + ' ₽',
    prevTotalText: prev && prev.total
      ? 'Прошлый счёт (' + (prev.from ? formatDateRu(prev.from) + '–' : '') + formatDateRu(prev.to || prev.date) + '): ' + formatMoney(prev.total) + ' ₽'
      : '',
    notes: notes,
    footer: footer || '',
  };
}

function escapeHtml_(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function invoiceHtml(view) {
  var e = escapeHtml_;
  var h = [];
  h.push('<!doctype html><html><head><meta charset="utf-8"><title>' + e(view.title) + '</title><style>',
    'body{font-family:Arial,Helvetica,sans-serif;color:#111;font-size:12px;margin:24px}',
    'h1{font-size:20px;margin:0 0 4px}.sub{color:#444;margin:0 0 2px}',
    'h2{font-size:14px;margin:18px 0 6px}',
    'table{border-collapse:collapse;width:100%}th,td{border:1px solid #bbb;padding:5px 6px;text-align:right}',
    'th{background:#f2f2f2;font-weight:bold}td.l,th.l{text-align:left}.muted{color:#666}',
    '.total{font-size:18px;font-weight:bold;margin:16px 0 4px}.notes{color:#555;margin-top:10px}',
    '</style></head><body>');
  h.push('<h1>' + e(view.title) + ' ' + e(view.monthText) + '</h1>', '<p class="sub">' + e(view.subtitle) + '</p>', '<p class="sub">' + e(view.dateText) + '</p>');
  if (view.meterRows.length) {
    h.push('<h2>По счётчикам</h2><table><tr><th class="l">Услуга</th><th>Было</th><th>Стало</th><th>Расход</th>',
      '<th>Тариф, ₽</th><th>Сумма, ₽</th><th>Прошлый период</th></tr>');
    view.meterRows.forEach(function (r) {
      var prevText = [r.prevConsumptionText, r.prevAmountText ? r.prevAmountText + ' ₽' : ''].filter(String).join(' / ');
      h.push('<tr><td class="l">' + e(r.label) + '</td><td>' + e(r.prevText) + '</td><td>' + e(r.currText) + '</td><td>'
        + e(r.consumptionText) + '</td><td>' + e(r.tariffText) + '</td><td>' + e(r.amountText) + '</td><td class="muted">'
        + e(prevText) + '</td></tr>');
    });
    h.push('</table>');
  }
  if (view.billRows.length) {
    h.push('<h2>' + e(view.billTitle) + '</h2><table><tr><th class="l">Статья</th><th>Сумма, ₽</th></tr>');
    view.billRows.forEach(function (r) { h.push('<tr><td class="l">' + e(r.label) + '</td><td>' + e(r.amountText) + '</td></tr>'); });
    h.push('</table>');
  }
  if (view.adjustmentRow) {
    h.push('<h2>Корректировка</h2><table><tr><td class="l">' + e(view.adjustmentRow.label) + '</td><td>'
      + e(view.adjustmentRow.amountText) + '</td></tr></table>');
  }
  h.push('<p class="total">Итого к оплате: ' + e(view.totalText) + '</p>');
  if (view.prevTotalText) h.push('<p class="muted">' + e(view.prevTotalText) + '</p>');
  if (view.notes.length) h.push('<p class="notes">' + view.notes.map(e).join('<br>') + '</p>');
  if (view.footer) h.push('<p>' + e(view.footer).replace(/\n/g, '<br>') + '</p>');
  h.push('</body></html>');
  return h.join('');
}

var HISTORY_METER_LINES = [
  { key: 'cold', article: 'ХВС', unit: 'м³' },
  { key: 'hot', article: 'ГВС (носитель)', unit: 'м³' },
  { key: 'sewage', article: 'Водоотведение', unit: 'м³' },
  { key: 'day', article: 'Электричество день', unit: 'кВт·ч' },
  { key: 'night', article: 'Электричество ночь', unit: 'кВт·ч' },
];

/** Rebuilds an invoice model from a «Счета» row summary and its «Начисления» rows (for past PDFs). */
function invoiceFromRecords(s, charges) {
  var meterLines = [];
  if (s.meter && s.meter.cold) {
    HISTORY_METER_LINES.forEach(function (m) {
      var v = s.meter[m.key] || {};
      meterLines.push({ key: m.key, article: m.article, unit: m.unit,
        prev: v.prev === undefined ? null : v.prev, curr: v.curr === undefined ? null : v.curr,
        consumption: v.consumption, tariff: v.tariff, amount: v.amount });
    });
  }
  var of = function (article) { return charges.filter(function (c) { return c.article === article; }); };
  var billLines = charges.filter(function (c) { return c.article === 'Отопление' || c.article === 'ГВС (энергия)'; })
    .map(function (c) { return { month: c.month, article: c.article, amount: c.amount }; });
  var recalcLines = of('Перерасчёты').map(function (c) {
    return { key: c.month + '|' + (c.note || ''), month: c.month, service: c.note || 'перерасчёт', reason: '', amount: c.amount, included: true };
  });
  var extraLines = of('Штраф за поверку').map(function (c) {
    return { label: 'Повышающий коэффициент (просроченная поверка)', amount: c.amount, month: c.month };
  });
  var adjNote = of('Корректировка').map(function (c) { return c.note; }).filter(String)[0];
  return {
    id: s.id, date: s.date || s.to,
    period: s.from ? { from: s.from, to: s.to, fromMonth: monthOf(s.from), toMonth: monthOf(s.to) } : null,
    readingsMonth: s.to ? monthOf(s.to) : null,
    tariffMonth: s.billMonths.length ? s.billMonths[s.billMonths.length - 1] : null,
    meterLines: meterLines, billLines: billLines, recalcLines: recalcLines, extraLines: extraLines,
    adjustment: s.adjustment ? { description: adjNote || 'Корректировка', amount: round2(s.adjustment) } : null,
    billMonths: s.billMonths.slice(), total: round2(s.total), warnings: [],
  };
}

function summaryKey_(s) {
  return (s.to || s.date || '') + '|' + s.id;
}

/** «Счета» summaries -> list for the page, newest first. */
function pastInvoices(summaries) {
  return summaries.slice().sort(function (a, b) { return summaryKey_(a) < summaryKey_(b) ? 1 : -1; }).map(function (s) {
    var month = s.to ? monthOf(s.to) : (s.billMonths.length ? s.billMonths[s.billMonths.length - 1] : monthOf(s.date));
    return {
      id: s.id, month: month, title: 'за ' + monthNameRu(month),
      period: s.from ? formatDateRu(s.from) + '–' + formatDateRu(s.to) : 'по ЕПД',
      totalText: formatMoney(s.total) + ' ₽', pdf: s.pdf || '',
    };
  });
}

/** The invoice just before `id` in time, or null. */
function previousSummary(summaries, id) {
  var sorted = summaries.slice().sort(function (a, b) { return summaryKey_(a) < summaryKey_(b) ? -1 : 1; });
  for (var i = 0; i < sorted.length; i++) if (sorted[i].id === id) return i > 0 ? sorted[i - 1] : null;
  return null;
}
