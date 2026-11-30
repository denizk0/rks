// Sheet tab headers and model <-> row mapping (pure). Dates and months are ISO strings here;
// Repo.js converts dates to Date cells and keeps months/IDs as text.

var READINGS_HEADERS = ['Дата', 'Расчётный месяц', 'ХВС, м³', 'ГВС, м³', 'Эл. день T1, кВт·ч', 'Эл. ночь T2, кВт·ч',
  'Источник', 'Фото', 'Комментарий'];

var BILLS_HEADERS = ['Месяц', 'Раздел', 'Услуга', 'Статья', 'Категория', 'Объём', 'Ед.', 'Тариф', 'Начислено',
  'Перерасчёт', 'Долг на начало', 'Оплачено', 'Итого', 'Основание перерасчёта', 'Файл'];

var INVOICES_HEADERS = ['ID', 'Дата счёта', 'Показания с', 'Показания по',
  'ХВС пред', 'ХВС тек', 'ХВС расход, м³', 'ХВС тариф', 'ХВС сумма',
  'ГВС пред', 'ГВС тек', 'ГВС расход, м³', 'ГВС тариф', 'ГВС сумма',
  'Водоотв. расход, м³', 'Водоотв. тариф', 'Водоотв. сумма',
  'Эл. день пред', 'Эл. день тек', 'Эл. день расход, кВт·ч', 'Эл. день тариф', 'Эл. день сумма',
  'Эл. ночь пред', 'Эл. ночь тек', 'Эл. ночь расход, кВт·ч', 'Эл. ночь тариф', 'Эл. ночь сумма',
  'Отопление', 'ГВС-энергия', 'Перерасчёты', 'Штраф за поверку', 'Корректировка',
  'Итого ЖКУ', 'Аренда', 'Итого', 'ЕПД (месяцы)', 'Расшифровка', 'Комментарий', 'PDF'];

var CHARGES_HEADERS = ['Счёт', 'Месяц', 'Статья', 'Объём', 'Ед.', 'Тариф', 'Сумма', 'Примечание'];

var ROW_METERS = ['cold', 'hot', 'day', 'night'];

function categoryKey_(label) {
  for (var k in CATEGORY_LABEL) if (CATEGORY_LABEL[k] === label) return k;
  return 'other';
}

function blank_(v) {
  return v === null || v === undefined ? '' : v;
}

function num_(v) {
  return v === '' || v === null || v === undefined ? null : Number(v);
}

// --- Показания ---

function readingToRow(r) {
  return [r.date, r.month, r.cold, r.hot, r.day, r.night, blank_(r.source), blank_(r.photos), blank_(r.comment)];
}

function rowToReading(row) {
  return { date: row[0], month: row[1], cold: num_(row[2]), hot: num_(row[3]), day: num_(row[4]), night: num_(row[5]),
    source: row[6], photos: row[7], comment: row[8] };
}

// --- ЕПД ---

function billToRows(bill, fileRef) {
  var reasons = {};
  (bill.recalcDetails || []).forEach(function (d) { reasons[d.service] = d.reason; });
  var rows = bill.lines.map(function (l) {
    return [bill.month, l.section, l.service, l.article, CATEGORY_LABEL[l.category], l.volume, l.unit, l.tariff,
      l.charged, l.recalc, l.debt, l.paid, l.total, l.recalc ? blank_(reasons[l.service]) : '', blank_(fileRef)];
  });
  (bill.penalty || []).forEach(function (p) {
    rows.push([bill.month, 'прочее', p.service + ' — повышающий коэффициент ' + p.coefficient, 'Штраф за поверку',
      CATEGORY_LABEL.penalty, '', '', '', p.amount, 0, '', '', '', '', blank_(fileRef)]);
  });
  if (bill.peni && bill.peni.charged) {
    rows.push([bill.month, 'прочее', 'Пени', 'Пени', CATEGORY_LABEL.peni, '', '', '', bill.peni.charged, 0, '', '', '', '', blank_(fileRef)]);
  }
  return rows;
}

function rowsToBills(rows) {
  var byMonth = {};
  rows.forEach(function (r) {
    var month = r[0];
    var b = byMonth[month] || (byMonth[month] = { month: month, columns: [], lines: [], recalcDetails: [], penalty: [],
      peni: { charged: 0, debtStart: 0 }, totals: {}, meters: [], checks: [] });
    var category = categoryKey_(r[4]);
    if (category === 'penalty') {
      var m = /— повышающий коэффициент (.+)$/.exec(r[2]);
      b.penalty.push({ service: String(r[2]).split(' — ')[0], coefficient: m ? Number(m[1]) : null, amount: Number(r[8]) });
      return;
    }
    if (category === 'peni') { b.peni.charged = Number(r[8]); return; }
    b.lines.push({ section: r[1], service: r[2], article: r[3], category: category, volume: num_(r[5]), unit: r[6],
      tariff: num_(r[7]), charged: Number(r[8]) || 0, recalc: Number(r[9]) || 0, debt: Number(r[10]) || 0,
      paid: Number(r[11]) || 0, total: Number(r[12]) || 0 });
    if (r[13]) b.recalcDetails.push({ service: r[2], reason: r[13], amount: Number(r[9]) || 0 });
  });
  return Object.keys(byMonth).sort().map(function (k) { return byMonth[k]; });
}

// --- Счета ---

/** Invoice (from computeInvoice) -> InvoiceSummary; summaries pass through unchanged. */
function invoiceSummaryOf(inv) {
  if (!inv.meterLines) return inv;
  var meter = {};
  inv.meterLines.forEach(function (l) {
    meter[l.key] = { prev: l.prev, curr: l.curr, consumption: l.consumption, tariff: l.tariff, amount: l.amount };
  });
  var sumOf = function (article) {
    return round2(inv.billLines.filter(function (l) { return l.article === article; })
      .reduce(function (s, l) { return s + l.amount; }, 0));
  };
  return {
    id: inv.id, date: inv.date,
    from: inv.period ? inv.period.from : '', to: inv.period ? inv.period.to : '',
    meter: meter,
    heating: sumOf('Отопление'),
    gvsEnergy: sumOf('ГВС (энергия)'),
    recalcs: round2(inv.recalcLines.filter(function (l) { return l.included; }).reduce(function (s, l) { return s + l.amount; }, 0)),
    penalty: 0,
    adjustment: inv.adjustment ? inv.adjustment.amount : 0,
    total: inv.total,
    billMonths: inv.billMonths.slice(),
  };
}

function invoiceToRow(inv, extra) {
  var s = invoiceSummaryOf(inv);
  var e = extra || {};
  var m = function (k) { return s.meter[k] || {}; };
  var row = [s.id, s.date, blank_(s.from), blank_(s.to)];
  ['cold', 'hot'].forEach(function (k) {
    row.push(blank_(m(k).prev), blank_(m(k).curr), blank_(m(k).consumption), blank_(m(k).tariff), blank_(m(k).amount));
  });
  row.push(blank_(m('sewage').consumption), blank_(m('sewage').tariff), blank_(m('sewage').amount));
  ['day', 'night'].forEach(function (k) {
    row.push(blank_(m(k).prev), blank_(m(k).curr), blank_(m(k).consumption), blank_(m(k).tariff), blank_(m(k).amount));
  });
  var rent = e.rent === null || e.rent === undefined ? '' : e.rent;
  row.push(s.heating, s.gvsEnergy, s.recalcs, s.penalty, s.adjustment, s.total,
    rent, rent === '' ? '' : s.total + Number(rent),
    s.billMonths.join(', '), blank_(e.breakdown), blank_(e.comment), blank_(e.pdf));
  return row;
}

function rowToInvoiceSummary(row) {
  var meter = {};
  var at = 4;
  ['cold', 'hot'].forEach(function (k) {
    meter[k] = { prev: num_(row[at]), curr: num_(row[at + 1]), consumption: num_(row[at + 2]), tariff: num_(row[at + 3]), amount: num_(row[at + 4]) };
    at += 5;
  });
  meter.sewage = { consumption: num_(row[at]), tariff: num_(row[at + 1]), amount: num_(row[at + 2]) };
  at += 3;
  ['day', 'night'].forEach(function (k) {
    meter[k] = { prev: num_(row[at]), curr: num_(row[at + 1]), consumption: num_(row[at + 2]), tariff: num_(row[at + 3]), amount: num_(row[at + 4]) };
    at += 5;
  });
  var hasMeters = meter.cold.amount !== null;
  return {
    id: row[0], date: row[1], from: row[2], to: row[3], meter: hasMeters ? meter : {},
    heating: Number(row[27]) || 0, gvsEnergy: Number(row[28]) || 0, recalcs: Number(row[29]) || 0,
    penalty: Number(row[30]) || 0, adjustment: Number(row[31]) || 0, total: Number(row[32]) || 0,
    billMonths: String(row[35] || '').split(',').map(function (x) { return x.trim(); }).filter(String),
    pdf: row[38],
  };
}

// --- Начисления ---

function chargeToRow(c) {
  return [c.invoiceId, c.month, c.article, blank_(c.volume), blank_(c.unit), blank_(c.tariff), c.amount, blank_(c.note)];
}

function rowToCharge(row) {
  return { invoiceId: row[0], month: row[1], article: row[2], volume: row[3], unit: row[4], tariff: row[5],
    amount: Number(row[6]), note: row[7] };
}
