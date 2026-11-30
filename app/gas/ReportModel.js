// Owner's report: article groups and the reference monthly summary (pure).
// Report.js writes SUMIFS formulas with the same semantics; reportSelfCheck compares both.

var REPORT_GROUPS = [
  { title: 'Электричество', articles: ['Электричество день', 'Электричество ночь'] },
  { title: 'Вода', articles: ['ХВС', 'ГВС (носитель)', 'Водоотведение'] },
  { title: 'ГВС (энергия)', articles: ['ГВС (энергия)'] },
  { title: 'Отопление', articles: ['Отопление'] },
  { title: 'ОДН', articles: ['ОДН'] },
  { title: 'Перерасчёты', articles: ['Перерасчёты'] },
  { title: 'Штраф за поверку', articles: ['Штраф за поверку'] },
  { title: 'Жилищные и прочие', articles: ['Капремонт', 'Содержание', 'ТКО', 'ВДГО', 'Пени', 'Прочее', 'Корректировка'] },
];

function reportArticles_() {
  var all = [];
  REPORT_GROUPS.forEach(function (g) { all = all.concat(g.articles); });
  return all;
}

/** {month: {bill, tenant}} from «ЕПД» rows and «Начисления» rows. */
function monthlySummary(billRows, chargeRows) {
  var articles = reportArticles_();
  var out = {};
  var at = function (m) { return out[m] || (out[m] = { bill: 0, tenant: 0 }); };
  billRows.forEach(function (r) {
    var s = at(r[0]);
    if (articles.indexOf(r[3]) >= 0) s.bill += Number(r[8]) || 0;
    if (r[4] !== CATEGORY_LABEL.insurance) s.bill += Number(r[9]) || 0;
  });
  chargeRows.forEach(function (r) {
    if (articles.indexOf(r[2]) >= 0) at(r[1]).tenant += Number(r[6]) || 0;
  });
  Object.keys(out).forEach(function (m) {
    out[m].bill = round2(out[m].bill);
    out[m].tenant = round2(out[m].tenant);
  });
  return out;
}
