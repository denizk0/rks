// «Отчёт» sheet (Apps Script only): formulas from reportLayout, formats, charts, self-check.

function reportMonths_(billRows, chargeRows) {
  var all = billRows.map(function (r) { return String(r[0]); })
    .concat(chargeRows.map(function (r) { return String(r[1]); }))
    .filter(function (m) { return /^\d{4}-\d{2}$/.test(m); }).sort();
  if (!all.length) return [];
  var months = [];
  for (var m = all[0]; m <= all[all.length - 1]; m = addMonths(m, 1)) months.push(m);
  return months;
}

function rebuildReport(ss) {
  ss = ss || openBook();
  var billRows = readRows_(ss, 'bills');
  var months = reportMonths_(billRows, readRows_(ss, 'charges'));
  var L = reportLayout(months, billRows.map(function (r) { return String(r[0]); }));
  var width = L.header1.length;
  var years = L.rows.length - months.length;
  var lastRow = years ? L.yearsStartRow + years - 1 : 2 + months.length;

  var sh = ss.getSheetByName(TAB.report) || ss.insertSheet(TAB.report);
  sh.getCharts().forEach(function (c) { sh.removeChart(c); });
  sh.clear();
  sh.getRange(1, 1, sh.getMaxRows(), sh.getMaxColumns()).breakApart();
  if (sh.getMaxColumns() < width) sh.insertColumnsAfter(sh.getMaxColumns(), width - sh.getMaxColumns());
  if (sh.getMaxRows() < lastRow + 40) sh.insertRowsAfter(sh.getMaxRows(), lastRow + 40 - sh.getMaxRows());

  sh.getRange(1, 1, sh.getMaxRows(), 1).setNumberFormat('@');
  sh.getRange(1, 1, 1, width).setValues([L.header1]);
  sh.getRange(2, 1, 1, width).setValues([L.header2]);
  sh.getRange(1, 1, 2, width).setFontWeight('bold').setHorizontalAlignment('center').setBackground('#f2f2f2');
  for (var i = 0; i < REPORT_GROUPS.length; i++) sh.getRange(1, 2 + 2 * i, 1, 2).merge();
  sh.getRange(1, 2 + 2 * REPORT_GROUPS.length, 1, 4).merge();
  if (!months.length) return;

  sh.getRange(3, 1, months.length, width).setValues(L.rows.slice(0, months.length));
  if (years) {
    sh.getRange(L.yearsStartRow, 1, years, width).setValues(L.rows.slice(months.length)).setFontWeight('bold');
  }
  sh.getRange(3, 2, lastRow - 2, width - 2).setNumberFormat(MONEY_FMT);
  sh.getRange(3, width, lastRow - 2, 1).setNumberFormat('0.0%');
  sh.setFrozenRows(2);
  sh.setFrozenColumns(1);

  var n = REPORT_GROUPS.length;
  var tenantCol = 3 + 2 * n;
  var ownerCol = 4 + 2 * n;
  var shareCol = 5 + 2 * n;
  var monthsLast = 2 + months.length;
  var chartRow = lastRow + 2;
  sh.insertChart(sh.newChart().asColumnChart()
    .addRange(sh.getRange(2, 1, months.length + 1, 1))
    .addRange(sh.getRange(2, tenantCol, months.length + 1, 1))
    .addRange(sh.getRange(2, ownerCol, months.length + 1, 1))
    .setNumHeaders(1).setStacked()
    .setOption('title', 'Платежи по месяцам: арендатор и собственник')
    .setPosition(chartRow, 1, 0, 0).setOption('width', 900).setOption('height', 320)
    .build());
  sh.insertChart(sh.newChart().asLineChart()
    .addRange(sh.getRange(2, 1, months.length + 1, 1))
    .addRange(sh.getRange(2, shareCol, months.length + 1, 1))
    .setNumHeaders(1)
    .setOption('title', 'Доля арендатора в платежах по ЕПД')
    .setOption('vAxis', { format: 'percent' })
    .setPosition(chartRow + 17, 1, 0, 0).setOption('width', 900).setOption('height', 280)
    .build());
  return monthsLast;
}

/** Differences > 0,01 between the report's totals and monthlySummary; empty = OK. */
function reportSelfCheck(ss) {
  ss = ss || openBook();
  SpreadsheetApp.flush();
  var expected = monthlySummary(readRows_(ss, 'bills'), readRows_(ss, 'charges'));
  var sh = ss.getSheetByName(TAB.report);
  if (!sh || sh.getLastRow() < 3) return ['Отчёт пуст — выполните «Перестроить отчёт»'];
  var n = REPORT_GROUPS.length;
  var values = sh.getRange(3, 1, sh.getLastRow() - 2, 5 + 2 * n).getValues();
  var issues = [];
  values.forEach(function (r) {
    var m = String(r[0]);
    if (!/^\d{4}-\d{2}$/.test(m)) return;
    var e = expected[m] || { bill: 0, tenant: 0 };
    var bill = Number(r[1 + 2 * n]) || 0;
    var tenant = Number(r[2 + 2 * n]) || 0;
    if (Math.abs(bill - e.bill) > 0.01) issues.push(m + ': по ЕПД ' + formatMoney(bill) + ' ≠ ' + formatMoney(e.bill));
    if (Math.abs(tenant - e.tenant) > 0.01) issues.push(m + ': арендатор ' + formatMoney(tenant) + ' ≠ ' + formatMoney(e.tenant));
  });
  return issues;
}
