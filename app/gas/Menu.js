// Spreadsheet menu (Apps Script only). Day-to-day items only; their names, explanations and result texts live in
// MenuInfo.js (MENU_ITEMS). The one-time setup and check functions at the bottom (importHistory in History.js,
// menuOrganizeDrive, menuVerifyInbox) have no menu item: pick them in the Apps Script editor's function list and
// press Run. See README «Setup from scratch».

function onOpen() {
  var menu = SpreadsheetApp.getUi().createMenu('RKS');
  MENU_ITEMS.forEach(function (item) { menu.addItem(item.title, item.fn); });
  menu.addSeparator().addItem(MENU_HELP_ITEM.title, MENU_HELP_ITEM.fn).addToUi();
  // No dialog here: a simple onOpen trigger runs with limited permissions and Google refuses to show one
  // («Specified permissions are not sufficient to call Ui.showModelessDialog»). The welcome window comes from
  // the installable trigger below, welcomeOnOpen.
}

/**
 * True only when we can tell that the person who opened the sheet is its owner. The app link works for the owner
 * alone, so everybody else (the sheet may be shared) gets no dialog. If the check can't be made, the answer is no.
 */
function isOwnerNow_() {
  try {
    var me = Session.getActiveUser().getEmail();
    var owner = SpreadsheetApp.getActive().getOwner();
    return !!me && !!owner && String(me).toLowerCase() === String(owner.getEmail()).toLowerCase();
  } catch (e) {
    return false;
  }
}

/**
 * Handler of an INSTALLABLE «On open» trigger (Apps Script → Triggers → function welcomeOnOpen, event source
 * «From spreadsheet», event type «On open»). Unlike the simple onOpen it has full permissions, so it can show a
 * window: a small modeless one with a button to the app, only for the owner. Never breaks opening the sheet.
 */
function welcomeOnOpen() {
  try {
    if (!isOwnerNow_()) return;
    // With the new version released, the window offers both; «помощник» is the default.
    var newUrl = wizardUrl();
    var html = HtmlService.createHtmlOutput(welcomeDialogHtml(webAppUrl(), newUrl)).setWidth(440).setHeight(newUrl ? 250 : 200);
    SpreadsheetApp.getUi().showModelessDialog(html, 'RKS — счёт арендатору');
  } catch (e) {
    // The menu is already there; a missing welcome window is not worth an error on every open.
  }
}

function menuInfo_(fn) {
  return MENU_ITEMS.filter(function (item) { return item.fn === fn; })[0];
}

/** Dialog after a menu item ran: what the item does («Что делает этот пункт») and what came out («Результат»). */
function showMenuDialog_(info, outcome) {
  var html = HtmlService.createHtmlOutput(menuDialogHtml(info, outcome)).setWidth(560).setHeight(menuDialogHeight(info, outcome));
  SpreadsheetApp.getUi().showModalDialog(html, info.title);
}

/** Runs `work` (returns {ok, lines, link?}); a failure becomes a «Не получилось» result instead of a bare error. */
function runMenuItem_(fn, work) {
  var outcome;
  try {
    outcome = work();
  } catch (e) {
    outcome = { ok: false, lines: ['Ошибка: ' + e.message] };
  }
  showMenuDialog_(menuInfo_(fn), outcome);
}

function reportMonthsNow_(ss) {
  return reportMonths_(readRows_(ss, 'bills'), readRows_(ss, 'charges'));
}

function menuOpenApp() {
  runMenuItem_('menuOpenApp', function () {
    return { ok: true, lines: ['Ссылка на приложение готова.'], link: { url: webAppUrl(), text: 'Открыть приложение RKS' } };
  });
}

function menuOpenWizard() {
  runMenuItem_('menuOpenWizard', function () { return openWizardOutcome(wizardUrl()); });
}

function menuRebuildReport() {
  runMenuItem_('menuRebuildReport', function () {
    var ss = openBook();
    ss.toast('Строю отчёт…', 'Перестроить отчёт', 20);
    rebuildReport(ss);
    return rebuildReportOutcome(reportMonthsNow_(ss));
  });
}

function menuSelfCheck() {
  runMenuItem_('menuSelfCheck', function () {
    var ss = openBook();
    return selfCheckOutcome(reportSelfCheck(ss), reportMonthsNow_(ss));
  });
}

function menuRebuildCatalog() {
  runMenuItem_('menuRebuildCatalog', function () {
    var ss = openBook();
    ss.toast('Читаю папку RKS и обновляю вкладку «Файлы»… это может занять до минуты.', 'Обновить список файлов', 60);
    return rebuildCatalogOutcome(rebuildCatalog(ss));
  });
}

function menuHelp() {
  var html = HtmlService.createHtmlOutput(menuHelpHtml()).setWidth(620).setHeight(560);
  SpreadsheetApp.getUi().showModalDialog(html, 'Справка по меню RKS');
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
