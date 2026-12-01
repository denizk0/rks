// «RKS» sheet menu: every item explains what it does and shows what came out (texts, dialogs, outcomes).
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadGas } from './gas-context.mjs';

const g = loadGas();
const items = () => [...g.MENU_ITEMS];

test('every menu item has a title, an explanation, a result description and a handler function', () => {
  assert.deepEqual(items().map(i => i.title),
    ['Открыть приложение', 'Открыть новую версию (помощник)', 'Перестроить отчёт', 'Самопроверка отчёта', 'Обновить список файлов']);
  for (const item of [...items(), g.MENU_HELP_ITEM]) {
    assert.ok(item.what.length > 40, item.title + ': what');
    assert.ok(item.result.length > 10, item.title + ': result');
    assert.equal(typeof g[item.fn], 'function', item.title + ': ' + item.fn);
  }
  assert.equal(new Set([...items(), g.MENU_HELP_ITEM].map(i => i.fn)).size, 6);
});

test('onOpen builds the menu from the same list, then a separator and the help item', () => {
  const calls = [];
  const menu = {
    addItem(label, fn) { calls.push(['item', label, fn]); return menu; },
    addSeparator() { calls.push(['separator']); return menu; },
    addToUi() { calls.push(['added']); return menu; },
  };
  g.SpreadsheetApp = { getUi: () => ({ createMenu: name => { calls.push(['menu', name]); return menu; } }) };
  g.onOpen();
  assert.deepEqual(calls.map(c => c.join('|')), [
    'menu|RKS',
    'item|Открыть приложение|menuOpenApp', 'item|Открыть новую версию (помощник)|menuOpenWizard',
    'item|Перестроить отчёт|menuRebuildReport',
    'item|Самопроверка отчёта|menuSelfCheck', 'item|Обновить список файлов|menuRebuildCatalog',
    'separator', 'item|Справка по меню|menuHelp', 'added']);
});

test('menuDialogHtml shows the explanation and the result; text is escaped', () => {
  const info = g.MENU_ITEMS[2];
  const html = g.menuDialogHtml(info, { ok: true, lines: ['Готово <b>2</b> & всё'] });
  assert.ok(!html.includes('<h3'), 'the window title names the item, the body does not repeat it');
  assert.ok(html.includes('Что делает этот пункт'));
  assert.ok(html.includes(info.what.slice(0, 40)));
  assert.ok(html.includes('Результат'));
  assert.ok(html.includes('✓ Готово'));
  assert.ok(html.includes('Готово &lt;b&gt;2&lt;/b&gt; &amp; всё'));
  assert.ok(!html.includes('<b>2</b>'));
});

test('a failed item shows «Не получилось» in red; a link is shown with its address', () => {
  const info = g.MENU_ITEMS[0];
  const bad = g.menuDialogHtml(info, { ok: false, lines: ['Ошибка: нет доступа'] });
  assert.ok(bad.includes('✗ Не получилось') && bad.includes('#c5221f') && bad.includes('Ошибка: нет доступа'));
  const link = g.menuDialogHtml(info, { ok: true, lines: ['Ссылка готова.'], link: { url: 'https://script.google.com/macros/s/X/exec', text: 'Открыть приложение RKS' } });
  assert.ok(link.includes('href="https://script.google.com/macros/s/X/exec"'));
  assert.ok(link.includes('Открыть приложение RKS'));
  assert.ok(g.menuDialogHeight(info, { ok: true, lines: ['a'], link: { url: 'u', text: 't' } }) > g.menuDialogHeight(info, { ok: true, lines: ['a'] }));
  assert.ok(g.menuDialogHeight(info, { ok: true, lines: new Array(80).fill('длинная строка результата') }) <= 620);
});

test('menuHelpHtml lists every item with what it does and what the person will see', () => {
  const html = g.menuHelpHtml();
  for (const item of [...items(), g.MENU_HELP_ITEM]) {
    assert.ok(html.includes(item.title), item.title);
    assert.ok(html.includes(item.what.slice(0, 40)), item.title + ' what');
    assert.ok(html.includes(item.result.slice(0, 30)), item.title + ' result');
  }
});

test('monthsWord and monthSpanText follow Russian grammar', () => {
  const w = n => `${n} ${g.monthsWord(n)}`;
  assert.deepEqual([1, 2, 4, 5, 11, 12, 14, 21, 22, 25].map(w),
    ['1 месяц', '2 месяца', '4 месяца', '5 месяцев', '11 месяцев', '12 месяцев', '14 месяцев', '21 месяц', '22 месяца', '25 месяцев']);
  assert.equal(g.monthSpanText(['2025-11', '2025-12', '2026-11']), 'ноябрь 2025 — ноябрь 2026');
  assert.equal(g.monthSpanText(['2026-11']), 'ноябрь 2026');
  assert.equal(g.monthSpanText([]), '');
});

test('rebuildReportOutcome: months and period, or a note that the report is empty', () => {
  const o = g.rebuildReportOutcome(['2025-11', '2025-12', '2026-01']);
  assert.equal(o.ok, true);
  assert.equal(o.lines[0], 'Отчёт построен: 3 месяца (ноябрь 2025 — январь 2026).');
  const empty = g.rebuildReportOutcome([]);
  assert.equal(empty.ok, true);
  assert.ok(empty.lines[0].includes('нет данных'));
});

test('selfCheckOutcome: no differences, or the list with what to do', () => {
  const ok = g.selfCheckOutcome([], ['2026-10', '2026-11']);
  assert.equal(ok.ok, true);
  assert.ok(ok.lines[0].startsWith('Расхождений нет') && ok.lines[0].includes('2 месяца'));
  const issues = Array.from({ length: 13 }, (_, i) => `2026-0${i % 9 + 1}: арендатор 1 ≠ 2`);
  const bad = g.selfCheckOutcome(issues, []);
  assert.equal(bad.ok, false);
  assert.equal(bad.lines[0], 'Найдено расхождений: 13.');
  assert.equal(bad.lines.length, 1 + 10 + 1 + 1);
  assert.ok(bad.lines.includes('… и ещё 3.'));
  assert.ok(bad.lines[bad.lines.length - 1].includes('Перестроить отчёт'));
});

test('rebuildCatalogOutcome counts the files by kind and mentions the archive only if it has files', () => {
  const o = g.rebuildCatalogOutcome({ total: 73, live: 73, archive: 0, bySection: { 'ЕПД': 13, 'Показания': 60, 'Счета': 0 } });
  assert.equal(o.ok, true);
  assert.equal(o.lines[0], 'Список обновлён: файлов 73 (ЕПД — 13, фото показаний — 60, счета — 0).');
  assert.equal(o.lines.length, 2);
  const withArchive = g.rebuildCatalogOutcome({ total: 5, live: 3, archive: 2, bySection: {} });
  assert.ok(withArchive.lines.some(l => l.includes('«Архив»: 2')));
});

test('menu handlers show the dialog with the title of the item; an error becomes «Не получилось»', () => {
  const shown = [];
  const out = () => ({ setWidth() { return this; }, setHeight(h) { this.h = h; return this; } });
  g.HtmlService = { createHtmlOutput: html => Object.assign(out(), { html }) };
  g.SpreadsheetApp = { getUi: () => ({ showModalDialog: (o, title) => shown.push({ html: o.html, title }) }) };
  g.env = name => (name === 'WEBAPP_DEPLOYMENT_ID' ? 'DEPLOY123' : 'x');
  g.menuOpenApp();
  assert.equal(shown[0].title, 'Открыть приложение');
  assert.ok(shown[0].html.includes('https://script.google.com/macros/s/DEPLOY123/exec'));
  assert.ok(shown[0].html.includes('Что делает этот пункт'));
  g.openBook = () => { throw new Error('таблица недоступна'); };
  g.menuSelfCheck();
  assert.equal(shown[1].title, 'Самопроверка отчёта');
  assert.ok(shown[1].html.includes('✗ Не получилось') && shown[1].html.includes('таблица недоступна'));
  g.menuHelp();
  assert.equal(shown[2].title, 'Справка по меню RKS');
  assert.ok(shown[2].html.includes('Самопроверка отчёта'));
});

test('welcomeDialogHtml: a button with the app link, and where to find it later', () => {
  const html = g.welcomeDialogHtml('https://script.google.com/macros/s/X/exec?a=1&b="2"');
  assert.ok(html.includes('href="https://script.google.com/macros/s/X/exec?a=1&amp;b=&quot;2&quot;"'));
  assert.ok(html.includes('Открыть приложение RKS'));
  assert.ok(html.includes('меню RKS'));
  assert.ok(html.includes('не блокирует'));
});

// onOpen with fakes: who is opening the sheet, and what the screen shows.
function openSheetAs({ me, owner, ownerThrows = false, uiThrows = false }) {
  const shown = [];
  const calls = [];
  const menu = { addItem() { return menu; }, addSeparator() { return menu; }, addToUi() { calls.push('menu'); return menu; } };
  g.Session = { getActiveUser: () => ({ getEmail: () => me }) };
  g.SpreadsheetApp = {
    getActive: () => ({ getOwner: () => { if (ownerThrows) throw new Error('no access'); return owner ? { getEmail: () => owner } : null; } }),
    getUi: () => ({
      createMenu: () => menu,
      showModelessDialog: (o, title) => { if (uiThrows) throw new Error('ui'); shown.push({ html: o.html, title, w: o.w, h: o.h }); },
    }),
  };
  g.HtmlService = { createHtmlOutput: html => ({ html, setWidth(w) { this.w = w; return this; }, setHeight(h) { this.h = h; return this; } }) };
  g.env = name => (name === 'WEBAPP_DEPLOYMENT_ID' ? 'DEPLOY123' : 'x');
  g.onOpen(); // the simple trigger: builds the menu
  const shownByOnOpen = shown.length;
  g.welcomeOnOpen(); // the installable trigger: the welcome window
  return { shown, calls, shownByOnOpen };
}

test('the owner gets the app window from the installable trigger (modeless, with the link); the simple onOpen shows none', () => {
  const { shown, calls, shownByOnOpen } = openSheetAs({ me: 'Owner@Example.com', owner: 'owner@example.com' });
  assert.deepEqual([...calls], ['menu']);
  assert.equal(shownByOnOpen, 0, 'a simple trigger is not allowed to show dialogs');
  assert.equal(shown.length, 1);
  assert.equal(shown[0].title, 'RKS — счёт арендатору');
  assert.ok(shown[0].html.includes('https://script.google.com/macros/s/DEPLOY123/exec'));
  assert.deepEqual([shown[0].w, shown[0].h], [440, 200]);
});

test('anybody who is not the owner, or whose identity is unknown, gets the menu but no window', () => {
  for (const who of [{ me: 'tenant@example.com', owner: 'owner@example.com' }, { me: '', owner: 'owner@example.com' },
    { me: 'owner@example.com', owner: null }, { me: 'owner@example.com', owner: 'o@x.com', ownerThrows: true }]) {
    const { shown, calls } = openSheetAs(who);
    assert.equal(shown.length, 0, JSON.stringify(who));
    assert.deepEqual([...calls], ['menu'], 'the menu is still built: ' + JSON.stringify(who));
  }
});

test('welcomeDialogHtml with the new version: «помощник» is the default button, the old version is a small link', () => {
  const html = g.welcomeDialogHtml('https://script.google.com/macros/s/OLD/exec', 'https://script.google.com/macros/s/NEW/exec?ui=wizard&x="1"');
  const newAt = html.indexOf('href="https://script.google.com/macros/s/NEW/exec?ui=wizard&amp;x=&quot;1&quot;"');
  const oldAt = html.indexOf('href="https://script.google.com/macros/s/OLD/exec"');
  assert.ok(newAt > 0 && oldAt > 0, 'both links');
  assert.ok(newAt < oldAt, 'the new version comes first');
  assert.ok(html.includes('Открыть помощник (новая версия)'));
  assert.ok(html.includes('Старая версия'));
  assert.ok(/<a [^>]*autofocus[^>]*>Открыть помощник/.test(html), 'the new version has the focus: Enter opens it');
  assert.ok(!/<a [^>]*autofocus[^>]*>Старая версия/.test(html));
  assert.ok(html.includes('«Открыть новую версию (помощник)»') && html.includes('«Открыть приложение»'), 'where to find both later');
  assert.ok(!html.includes('Открыть приложение RKS</a>'), 'no old-style single button');
});

test('the owner gets the choice when the new version is released; without it the window is as before', () => {
  const saved = g.ENV;
  g.ENV = { ...saved, WIZARD_DEPLOYMENT_ID: 'BETA9' };
  try {
    const { shown } = openSheetAs({ me: 'owner@example.com', owner: 'owner@example.com' });
    assert.equal(shown.length, 1);
    assert.ok(shown[0].html.includes('https://script.google.com/macros/s/BETA9/exec?ui=wizard'));
    assert.ok(shown[0].html.includes('https://script.google.com/macros/s/DEPLOY123/exec'));
    assert.deepEqual([shown[0].w, shown[0].h], [440, 250]);
  } finally {
    g.ENV = saved;
  }
});

test('a failure of the window itself never breaks opening the sheet', () => {
  const { calls } = openSheetAs({ me: 'owner@example.com', owner: 'owner@example.com', uiThrows: true });
  assert.deepEqual([...calls], ['menu']);
});
