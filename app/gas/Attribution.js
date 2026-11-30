// Spreads an invoice over calendar months for the owner's report (pure).

var CHAIN_ARTICLES = [
  { key: 'cold', article: 'ХВС', unit: 'м³', decimals: 3 },
  { key: 'hot', article: 'ГВС (носитель)', unit: 'м³', decimals: 3 },
  { key: 'sewage', article: 'Водоотведение', unit: 'м³', decimals: 3 },
  { key: 'day', article: 'Электричество день', unit: 'кВт·ч', decimals: 2 },
  { key: 'night', article: 'Электричество ночь', unit: 'кВт·ч', decimals: 2 },
];

/** Months a readings interval covers: (fromMonth, toMonth]; same month -> [toMonth]. */
function splitMonths(fromMonth, toMonth) {
  if (toMonth <= fromMonth) return [toMonth];
  var out = [];
  for (var m = addMonths(fromMonth, 1); m <= toMonth; m = addMonths(m, 1)) out.push(m);
  return out;
}

/** Split `total` into n shares; rounded shares with the last one taking the remainder. */
function splitEven_(total, n, round, decimals) {
  if (!round) {
    var even = [];
    for (var i = 0; i < n; i++) even.push(total / n);
    return even;
  }
  var shares = [];
  var acc = 0;
  for (var j = 0; j < n - 1; j++) {
    var s = roundTo(total / n, decimals);
    shares.push(s);
    acc += s;
  }
  shares.push(roundTo(total - acc, decimals));
  return shares;
}

/**
 * Charge lines for the metered articles between consecutive reading sets.
 * round=true: amounts are round2(consumption × tariff) split with kopecks preserved
 * (matches invoice lines); round=false: exact values (history).
 */
function chainCharges(invoiceId, chain, tariffs, round) {
  var lines = [];
  for (var i = 1; i < chain.length; i++) {
    var used = consumptionOf(chain[i - 1], chain[i]);
    var months = splitMonths(chain[i - 1].month, chain[i].month);
    CHAIN_ARTICLES.forEach(function (a) {
      var exact = used[a.key] * tariffs[a.key];
      var amount = round ? round2(exact) : exact;
      if (!used[a.key] && !amount) return;
      var amounts = splitEven_(amount, months.length, round, 2);
      var volumes = splitEven_(used[a.key], months.length, round, a.decimals);
      months.forEach(function (m, k) {
        lines.push({ invoiceId: invoiceId, month: m, article: a.article, volume: volumes[k], unit: a.unit,
          tariff: tariffs[a.key], amount: amounts[k], note: '' });
      });
    });
  }
  return lines;
}

function invoiceCharges(invoice) {
  var lines = [];
  if (invoice.period && invoice.meterLines.length) {
    var prev = { month: invoice.period.fromMonth };
    var curr = { month: invoice.period.toMonth };
    var tariffs = {};
    invoice.meterLines.forEach(function (l) {
      tariffs[l.key] = l.tariff;
      if (l.key !== 'sewage') { prev[l.key] = l.prev; curr[l.key] = l.curr; }
    });
    lines = lines.concat(chainCharges(invoice.id, [prev, curr], tariffs, true));
  }
  invoice.billLines.forEach(function (l) {
    lines.push({ invoiceId: invoice.id, month: l.month, article: l.article, volume: '', unit: '', tariff: '', amount: l.amount, note: 'ЕПД ' + l.month });
  });
  invoice.recalcLines.forEach(function (l) {
    if (!l.included) return;
    lines.push({ invoiceId: invoice.id, month: l.month, article: 'Перерасчёты', volume: '', unit: '', tariff: '', amount: l.amount, note: l.service });
  });
  if (invoice.adjustment) {
    lines.push({ invoiceId: invoice.id, month: invoice.readingsMonth || monthOf(invoice.date), article: 'Корректировка',
      volume: '', unit: '', tariff: '', amount: invoice.adjustment.amount, note: invoice.adjustment.description });
  }
  return lines;
}
