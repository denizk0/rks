// One-time history import (Apps Script only) from the generated HistoryData.js.

function importHistory() {
  var ui = SpreadsheetApp.getUi();
  if (typeof HISTORY_DATA === 'undefined') {
    ui.alert('Нет данных истории: HistoryData.js не выложен.');
    return;
  }
  var ss = openBook();
  ensureTabs(ss);
  var busy = ['readings', 'bills', 'invoices', 'charges'].filter(function (k) {
    return ss.getSheetByName(TAB[k]).getLastRow() > 1;
  }).map(function (k) { return TAB[k]; });
  if (busy.length) {
    ui.alert('Импорт отменён: вкладки уже заполнены — ' + busy.join(', ') + '.');
    return;
  }
  appendRows_(ss, 'readings', HISTORY_DATA.readings);
  appendRows_(ss, 'bills', HISTORY_DATA.bills);
  appendRows_(ss, 'invoices', HISTORY_DATA.invoices);
  appendRows_(ss, 'charges', HISTORY_DATA.charges);
  rebuildReport(ss);
  ui.alert('История загружена: показаний ' + HISTORY_DATA.readings.length + ', строк ЕПД ' + HISTORY_DATA.bills.length
    + ', счетов ' + HISTORY_DATA.invoices.length + ', начислений ' + HISTORY_DATA.charges.length + '.');
}
