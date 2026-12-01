// Spreadsheet menu (Apps Script only). Day-to-day items only. The one-time setup and check functions below
// (importHistory in History.js, menuOrganizeDrive, menuVerifyInbox) have no menu item: pick them in the
// Apps Script editor's function list and press Run. See README «Setup from scratch».

function onOpen() {
  SpreadsheetApp.getUi().createMenu('RKS')
    .addItem('Открыть приложение', 'menuOpenApp')
    .addItem('Перестроить отчёт', 'menuRebuildReport')
    .addItem('Самопроверка отчёта', 'menuSelfCheck')
    .addItem('Обновить список файлов', 'menuRebuildCatalog')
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

function menuRebuildCatalog() {
  var r = rebuildCatalog(openBook());
  SpreadsheetApp.getUi().alert('Список файлов обновлён (вкладка «' + CATALOG_TAB + '»): всего ' + r.total
    + (r.archive ? ', из них только в архиве ' + r.archive : '') + '.');
}

// ---- One-time setup / checks, run from the Apps Script editor (no menu item) ----

/** Builds the Drive folder tree and moves the sheet into RKS. Safe to repeat. */
function menuOrganizeDrive() {
  var r = organizeDrive();
  var html = HtmlService.createHtmlOutput(
    '<div style="font-family:Arial;font-size:14px"><p>' + (r.done.length ? r.done.join('<br>') : 'Всё уже на месте.') + '</p>'
    + '<p><a href="' + r.folderUrl + '" target="_blank">Открыть папку RKS</a></p></div>')
    .setWidth(380).setHeight(160);
  SpreadsheetApp.getUi().showModalDialog(html, 'RKS');
}

/** Checks every file of the local inbox (InboxManifest.js) against the Drive folders by name and size. */
function menuVerifyInbox() {
  var c = verifyInbox();
  var text;
  if (!c.checked) {
    text = 'Сверка не выполнена: нет gas/InboxManifest.js (npm run inbox, затем npm run deploy).';
  } else if (!c.missing.length && !c.mismatched.length) {
    text = 'Все ' + c.checked + ' файлов локальной inbox на месте в папках RKS, размеры совпадают.';
  } else {
    text = ['Проверено ' + c.checked + ', нет в Drive: ' + c.missing.length + ', другой размер: ' + c.mismatched.length + '.']
      .concat(c.missing.concat(c.mismatched).slice(0, 8)).join('\n');
  }
  SpreadsheetApp.getUi().alert(text);
}
