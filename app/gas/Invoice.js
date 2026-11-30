// Tenant invoice calculation (pure). Rules: docs/superpowers/specs/2026-11-30-rks-tenant-billing-design.md §2.

var INVOICE_METER_LINES = [
  { key: 'cold', article: 'ХВС', unit: 'м³' },
  { key: 'hot', article: 'ГВС (носитель)', unit: 'м³' },
  { key: 'sewage', article: 'Водоотведение', unit: 'м³' },
  { key: 'day', article: 'Электричество день', unit: 'кВт·ч' },
  { key: 'night', article: 'Электричество ночь', unit: 'кВт·ч' },
];

function latestBill(bills) {
  return bills.reduce(function (best, b) { return !best || b.month > best.month ? b : best; }, null);
}

function pendingBills(bills, invoicedMonths) {
  return bills
    .filter(function (b) { return b.month >= FIRST_BILLABLE_MONTH && invoicedMonths.indexOf(b.month) < 0; })
    .sort(function (a, b) { return a.month < b.month ? -1 : 1; });
}

function tariffsOf_(bill) {
  var t = {};
  INVOICE_METER_LINES.forEach(function (m) {
    var line = bill.lines.filter(function (l) { return l.article === m.article; })[0];
    if (!line || !(line.tariff > 0)) throw new Error('В ЕПД за ' + monthNameRu(bill.month) + ' нет тарифа: ' + m.article);
    t[m.key] = line.tariff;
  });
  return t;
}

function computeInvoice(state, input) {
  var bills = state.bills || [];
  var tariffBill = latestBill(bills);
  if (!tariffBill) throw new Error('Нет ЕПД для тарифов');
  var pending = pendingBills(bills, state.invoicedMonths || []);
  var readings = input.readings || null;
  if (!readings && !pending.length) throw new Error('Нечего выставлять: нет новых показаний и невыставленных ЕПД');

  var tariffs = tariffsOf_(tariffBill);
  var inv = {
    id: readings ? readings.date : input.date,
    date: input.date,
    period: null,
    readingsMonth: null,
    tariffMonth: tariffBill.month,
    meterLines: [],
    billLines: [],
    recalcLines: [],
    adjustment: null,
    billMonths: pending.map(function (b) { return b.month; }),
    total: 0,
    warnings: [],
  };

  if (readings) {
    var prev = state.lastReadings;
    if (!prev) throw new Error('Нет прошлых показаний');
    var toMonth = readings.month || monthOf(readings.date);
    inv.period = { from: prev.date, to: readings.date, fromMonth: prev.month, toMonth: toMonth };
    inv.readingsMonth = toMonth;
    var used = consumptionOf(prev, readings);
    INVOICE_METER_LINES.forEach(function (m) {
      inv.meterLines.push({
        key: m.key, article: m.article,
        prev: m.key === 'sewage' ? null : prev[m.key],
        curr: m.key === 'sewage' ? null : readings[m.key],
        consumption: used[m.key], unit: m.unit, tariff: tariffs[m.key],
        amount: round2(used[m.key] * tariffs[m.key]),
      });
    });
    var months = monthDiff(prev.month, toMonth);
    if (months > 1) inv.warnings.push('Показания за ' + months + ' мес.');
  }

  var overrides = input.recalcOverrides || {};
  pending.forEach(function (b) {
    ['Отопление', 'ГВС (энергия)'].forEach(function (article) {
      b.lines.forEach(function (l) {
        if (l.article === article && l.charged > 0) inv.billLines.push({ month: b.month, article: article, amount: l.charged });
      });
    });
    b.lines.forEach(function (l) {
      if (!l.recalc || l.category === 'insurance') return;
      var key = b.month + '|' + l.service;
      var detail = (b.recalcDetails || []).filter(function (d) { return d.service === l.service; })[0];
      var included = RECALC_DEFAULT_CATEGORIES.indexOf(l.category) >= 0;
      if (Object.prototype.hasOwnProperty.call(overrides, key)) included = !!overrides[key];
      inv.recalcLines.push({ key: key, month: b.month, service: l.service, reason: detail ? detail.reason : '', amount: l.recalc, included: included });
    });
  });
  if (!pending.length) inv.warnings.push('Новой ЕПД нет — тарифы из ЕПД за ' + monthNameRu(tariffBill.month));

  if (input.adjustment && Number(input.adjustment.amount)) {
    inv.adjustment = { description: input.adjustment.description || 'Корректировка', amount: round2(Number(input.adjustment.amount)) };
  }

  var total = 0;
  inv.meterLines.forEach(function (l) { total += l.amount; });
  inv.billLines.forEach(function (l) { total += l.amount; });
  inv.recalcLines.forEach(function (l) { if (l.included) total += l.amount; });
  if (inv.adjustment) total += inv.adjustment.amount;
  inv.total = round2(total);
  return inv;
}

/** Month the invoice is for: the closing readings' month, else the last EPD month. */
function invoiceMonth(invoice) {
  if (invoice.readingsMonth) return invoice.readingsMonth;
  if (invoice.billMonths && invoice.billMonths.length) return invoice.billMonths[invoice.billMonths.length - 1];
  return monthOf(invoice.date);
}
