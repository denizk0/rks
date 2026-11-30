// Spreadsheet adapter (Apps Script only): data tabs, formats, reading state, appending rows.

var MONEY_FMT = '#,##0.00';
var DATE_FMT = 'dd.mm.yyyy';

// [0-based column, number format] per data tab; text columns ('@') are set before any write
// so months "2026-11" and IDs "2026-12-20" are never turned into dates.
// Built lazily: Apps Script runs files alphabetically, Repo.js before Rows.js.
function tabSpecs_() {
  return {
  readings: { headers: READINGS_HEADERS, dateCols: [0],
    formats: [[0, DATE_FMT], [1, '@'], [2, '0.000'], [3, '0.000'], [4, '0.00'], [5, '0.00']] },
  bills: { headers: BILLS_HEADERS, dateCols: [],
    formats: [[0, '@'], [5, '0.######'], [7, '0.00####'], [8, MONEY_FMT], [9, MONEY_FMT], [10, MONEY_FMT], [11, MONEY_FMT], [12, MONEY_FMT]] },
  invoices: { headers: INVOICES_HEADERS, dateCols: [1, 2, 3],
    formats: [[0, '@'], [1, DATE_FMT], [2, DATE_FMT], [3, DATE_FMT],
      [4, '0.000'], [5, '0.000'], [6, '0.000'], [7, '0.00'], [8, MONEY_FMT],
      [9, '0.000'], [10, '0.000'], [11, '0.000'], [12, '0.00'], [13, MONEY_FMT],
      [14, '0.000'], [15, '0.00'], [16, MONEY_FMT],
      [17, '0.00'], [18, '0.00'], [19, '0.00'], [20, '0.00'], [21, MONEY_FMT],
      [22, '0.00'], [23, '0.00'], [24, '0.00'], [25, '0.00'], [26, MONEY_FMT],
      [27, MONEY_FMT], [28, MONEY_FMT], [29, MONEY_FMT], [30, MONEY_FMT], [31, MONEY_FMT], [32, MONEY_FMT],
      [33, MONEY_FMT], [34, MONEY_FMT], [35, '@']] },
  charges: { headers: CHARGES_HEADERS, dateCols: [],
    formats: [[0, '@'], [1, '@'], [3, '0.000'], [5, '0.00'], [6, MONEY_FMT]] },
  };
}

function openBook() {
  return SpreadsheetApp.openById(env('SPREADSHEET_ID'));
}

function ensureTabs(ss) {
  var specs = tabSpecs_();
  Object.keys(specs).forEach(function (key) {
    var spec = specs[key];
    var sh = ss.getSheetByName(TAB[key]) || ss.insertSheet(TAB[key]);
    if (sh.getLastRow() === 0) {
      sh.getRange(1, 1, 1, spec.headers.length).setValues([spec.headers]).setFontWeight('bold');
      sh.setFrozenRows(1);
    }
    var rows = Math.max(1, sh.getMaxRows() - 1);
    spec.formats.forEach(function (f) { sh.getRange(2, f[0] + 1, rows, 1).setNumberFormat(f[1]); });
  });
}

function isoToDate_(v) {
  if (!v || typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return v === null || v === undefined ? '' : v;
  var p = v.split('-');
  // Noon, not midnight: the sheet's time zone may differ from the script's (e.g. Vilnius vs Moscow), and a
  // midnight date then shows as the previous day for part of the year. Noon is the same calendar day in both.
  return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]), 12);
}

function dateToIso_(v) {
  if (Object.prototype.toString.call(v) === '[object Date]') {
    return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }
  return v === null || v === undefined ? '' : v;
}

function readRows_(ss, key) {
  var sh = ss.getSheetByName(TAB[key]);
  if (!sh || sh.getLastRow() < 2) return [];
  var spec = tabSpecs_()[key];
  return sh.getRange(2, 1, sh.getLastRow() - 1, spec.headers.length).getValues()
    .filter(function (r) { return r[0] !== '' && r[0] !== null; })
    .map(function (r) {
      spec.dateCols.forEach(function (c) { r[c] = dateToIso_(r[c]); });
      return r;
    });
}

function appendRows_(ss, key, rows) {
  if (!rows || !rows.length) return;
  var spec = tabSpecs_()[key];
  var sh = ss.getSheetByName(TAB[key]);
  var out = rows.map(function (r) {
    var copy = r.slice();
    spec.dateCols.forEach(function (c) { copy[c] = isoToDate_(copy[c]); });
    return copy;
  });
  var start = sh.getLastRow() + 1;
  var need = start + out.length - 1 - sh.getMaxRows();
  if (need > 0) sh.insertRowsAfter(sh.getMaxRows(), need);
  sh.getRange(start, 1, out.length, spec.headers.length).setValues(out);
}

function loadState(ss) {
  var readings = readRows_(ss, 'readings').map(rowToReading)
    .sort(function (a, b) { return a.date < b.date ? -1 : 1; });
  var bills = rowsToBills(readRows_(ss, 'bills'));
  var invoices = readRows_(ss, 'invoices').map(rowToInvoiceSummary);
  var withReadings = invoices.filter(function (i) { return i.to; })
    .sort(function (a, b) { return a.to < b.to ? -1 : 1; });
  var lastInvoice = invoices.slice().sort(function (a, b) {
    var ka = a.to || a.date;
    var kb = b.to || b.date;
    return ka < kb ? -1 : ka > kb ? 1 : (a.id < b.id ? -1 : 1);
  }).pop() || null;
  var lastTo = withReadings.length ? withReadings[withReadings.length - 1].to : null;
  var lastReadings = null;
  readings.forEach(function (r) { if (lastTo && r.date <= lastTo) lastReadings = r; });
  var invoicedMonths = [];
  invoices.forEach(function (i) {
    i.billMonths.forEach(function (m) { if (invoicedMonths.indexOf(m) < 0) invoicedMonths.push(m); });
  });
  return {
    readings: readings, bills: bills, invoices: invoices, lastInvoice: lastInvoice,
    lastReadings: lastReadings, invoicedMonths: invoicedMonths, typical: typicalMonthly(readings),
  };
}

function appendRecords(ss, records) {
  if (records.readingRow) appendRows_(ss, 'readings', [records.readingRow]);
  appendRows_(ss, 'bills', records.billRows);
  appendRows_(ss, 'invoices', [records.invoiceRow]);
  appendRows_(ss, 'charges', records.chargeRows);
}
