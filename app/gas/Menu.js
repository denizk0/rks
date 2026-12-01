// Spreadsheet menu (Apps Script only).

function onOpen() {
  SpreadsheetApp.getUi().createMenu('RKS')
    .addItem('Открыть приложение', 'menuOpenApp')
    .addItem('Перестроить отчёт', 'menuRebuildReport')
    .addItem('Самопроверка отчёта', 'menuSelfCheck')
    .addSeparator()
    .addItem('Собрать всё в папке RKS', 'menuOrganizeDrive')
    .addItem('Перенести историю из Архива в рабочие папки', 'menuCopyArchiveToLive')
    .addItem('Обновить список файлов', 'menuRebuildCatalog')
    .addItem('Импорт истории', 'importHistory')
    .addItem('Пробный PDF', 'menuSamplePdf')
    .addToUi();
}

function menuOpenApp() {
  var url = webAppUrl();
  var html = HtmlService.createHtmlOutput(
    '<div style="font-family:Arial;font-size:14px">'
    + '<p><a href="' + url + '" target="_blank" onclick="setTimeout(function(){google.script.host.close()},500)">'
    + 'Открыть приложение RKS</a></p>'
    + '<p style="color:#666;font-size:12px;word-break:break-all">' + url + '</p></div>')
    .setWidth(420).setHeight(140);
  SpreadsheetApp.getUi().showModalDialog(html, 'RKS');
}

function menuRebuildReport() {
  rebuildReport(openBook());
  SpreadsheetApp.getUi().alert('Отчёт перестроен.');
}

function menuSelfCheck() {
  var issues = reportSelfCheck(openBook());
  SpreadsheetApp.getUi().alert(issues.length ? 'Расхождения:\n' + issues.join('\n') : 'Расхождений нет.');
}

function menuOrganizeDrive() {
  var r = organizeDrive();
  var html = HtmlService.createHtmlOutput(
    '<div style="font-family:Arial;font-size:14px"><p>' + (r.done.length ? r.done.join('<br>') : 'Всё уже на месте.') + '</p>'
    + '<p><a href="' + r.folderUrl + '" target="_blank">Открыть папку RKS</a></p></div>')
    .setWidth(380).setHeight(160);
  SpreadsheetApp.getUi().showModalDialog(html, 'RKS');
}

function menuCopyArchiveToLive() {
  var r = copyArchiveToLive();
  var c = r.check;
  var lines = ['Скопировано из Архива: ' + r.copied + ', уже были в рабочих папках: ' + r.existing + '.'];
  if (!c.checked) {
    lines.push('Сверка с локальной папкой inbox не выполнена: нет gas/InboxManifest.js (npm run inbox, затем npm run deploy).');
  } else if (!c.missing.length && !c.mismatched.length) {
    lines.push('Сверка с локальной inbox: все ' + c.checked + ' файлов на месте, размеры совпадают.');
  } else {
    lines.push('Сверка с локальной inbox: проверено ' + c.checked + ', нет в Drive: ' + c.missing.length
      + ', другой размер: ' + c.mismatched.length + '.');
    lines = lines.concat(c.missing.concat(c.mismatched).slice(0, 8));
  }
  try { rebuildCatalog(openBook()); lines.push('Список файлов обновлён.'); } catch (e) { lines.push('Список файлов не обновлён: ' + e.message); }
  SpreadsheetApp.getUi().alert(lines.join('\n'));
}

function menuRebuildCatalog() {
  var r = rebuildCatalog(openBook());
  SpreadsheetApp.getUi().alert('Список файлов обновлён (вкладка «' + CATALOG_TAB + '»): всего ' + r.total
    + ', в рабочих папках ' + r.live + ', только в архиве ' + r.archive + '.');
}

// Temporary diagnostic (Tasks 1/8): renders a sample invoice PDF into Drive.
function menuSamplePdf() {
  var inv = {
    id: '2026-12-20', date: '2026-12-21', period: { from: '2026-11-20', to: '2026-12-20', fromMonth: '2026-11', toMonth: '2026-12' },
    readingsMonth: '2026-12', tariffMonth: '2026-11',
    meterLines: [
      { key: 'cold', prev: 289.303, curr: 298.5, consumption: 9.197, tariff: 65.21, amount: 599.74 },
      { key: 'hot', prev: 95.028, curr: 99.5, consumption: 4.472, tariff: 65.21, amount: 291.62 },
      { key: 'sewage', prev: null, curr: null, consumption: 13.669, tariff: 48.1, amount: 657.48 },
      { key: 'day', prev: 4983.49, curr: 5100, consumption: 116.51, tariff: 9.63, amount: 1121.99 },
      { key: 'night', prev: 1923.67, curr: 1980, consumption: 56.33, tariff: 4.33, amount: 243.91 }],
    billLines: [{ month: '2026-11', article: 'Отопление', amount: 1267.34 }, { month: '2026-11', article: 'ГВС (энергия)', amount: 1001.04 }],
    recalcLines: [
      { key: '2026-11|ВОДООТВЕДЕНИЕ ОДН', month: '2026-11', service: 'ВОДООТВЕДЕНИЕ ОДН', reason: 'Ежегодная корректировка согласно ПП №491', amount: 22.48, included: true },
      { key: '2026-11|ХОЛОДНОЕ В/С ОДН', month: '2026-11', service: 'ХОЛОДНОЕ В/С ОДН', reason: 'Ежегодная корректировка согласно ПП №491', amount: 34.22, included: true }],
    adjustment: null, billMonths: ['2026-11'], total: 5239.82, warnings: [],
  };
  var pdf = renderInvoicePdf(invoiceView(inv, null, 'Пробный счёт — проверка кириллицы и таблиц'), inv.id);
  var file = rksRootFolder_().createFile(pdf.setName('Пробный счёт.pdf'));
  var html = HtmlService.createHtmlOutput('<p style="font-family:Arial"><a href="' + file.getUrl() + '" target="_blank">Открыть пробный PDF</a></p>')
    .setWidth(320).setHeight(80);
  SpreadsheetApp.getUi().showModalDialog(html, 'Пробный PDF');
}
