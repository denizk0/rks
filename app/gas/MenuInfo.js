// Texts and dialogs of the «RKS» sheet menu (pure; Menu.js shows them). The person who uses the sheet sees,
// for every menu item, what it does and what came out of it, in plain Russian.

var MENU_ITEMS = [
  {
    title: 'Открыть приложение', fn: 'menuOpenApp',
    what: 'Показывает ссылку на приложение RKS — страницу, где вы загружаете квитанцию ЕПД и фото счётчиков, проверяете '
      + 'распознанные цифры и скачиваете счёт арендатору. Ссылка работает только из вашего Google-аккаунта.',
    result: 'Окно со ссылкой на приложение. Нажмите на неё — приложение откроется в новой вкладке.',
  },
  {
    title: 'Открыть новую версию (помощник)', fn: 'menuOpenWizard',
    what: 'Показывает ссылку на новую версию приложения — пошаговый помощник: квитанция и тарифы, показания счётчиков, '
      + 'счёт арендатору, с подсказками на каждом шаге. Старая версия остаётся в пункте «Открыть приложение». '
      + 'Счета, сохранённые в новой версии, — настоящие, как в старой.',
    result: 'Окно со ссылкой на новую версию. Нажмите на неё — помощник откроется в новой вкладке.',
  },
  {
    title: 'Перестроить отчёт', fn: 'menuRebuildReport',
    what: 'Заново строит вкладку «Отчёт» по данным вкладок «ЕПД» и «Начисления»: по каждому месяцу — сколько начислено по ЕПД, '
      + 'сколько из этого оплачивает арендатор и сколько собственник, доля арендатора; итоги по годам и две диаграммы. '
      + 'Другие вкладки не меняются. После сохранения счёта отчёт обновляется сам, этот пункт нужен, если вы поправили данные вручную.',
    result: 'Сообщение «Отчёт построен» с числом месяцев и периодом. Вкладка «Отчёт» обновлена.',
  },
  {
    title: 'Самопроверка отчёта', fn: 'menuSelfCheck',
    what: 'Сверяет итоги вкладки «Отчёт» (начислено по ЕПД и оплата арендатора за каждый месяц) с суммами, которые приложение '
      + 'отдельно пересчитывает из вкладок «ЕПД» и «Начисления». Ничего не меняет — только сообщает, сходятся ли цифры.',
    result: '«Расхождений нет» с числом проверенных месяцев либо список месяцев и сумм, которые не сходятся.',
  },
  {
    title: 'Обновить список файлов', fn: 'menuRebuildCatalog',
    what: 'Читает папку RKS на Google Диске и заново записывает вкладку «Файлы»: все квитанции ЕПД, фото показаний (с указанием '
      + 'счётчика) и PDF счетов — с датой, размером и ссылками «Открыть» и «Скачать». Сами файлы не меняются. Занимает до минуты. '
      + 'После сохранения счёта список обновляется сам, этот пункт нужен, если вы добавили или удалили файлы в Drive вручную.',
    result: 'Сообщение с числом файлов по видам (ЕПД, показания, счета). Вкладка «Файлы» обновлена.',
  },
];

var MENU_HELP_ITEM = {
  title: 'Справка по меню', fn: 'menuHelp',
  what: 'Показывает описание всех пунктов меню RKS: что делает каждый и что вы увидите в результате.',
  result: 'Окно со списком всех пунктов меню и описанием каждого. Таблица не меняется.',
};

var MENU_DIALOG_STYLE_ = 'font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.4;color:#202124';

function menuLabel_(text) {
  return '<p style="margin:0 0 2px;font-size:12px;color:#5f6368;text-transform:uppercase;letter-spacing:.04em">' + escapeHtml_(text) + '</p>';
}

/**
 * The dialog after a menu item ran. outcome = {ok, lines[], link?: {url, text}}:
 * «Что делает этот пункт» (the item's explanation) and «Результат» (what happened this time).
 */
function menuDialogHtml(info, outcome) {
  var e = escapeHtml_;
  // The window title (set by Menu.js) already names the item, so the body starts with the explanation.
  var h = ['<div style="' + MENU_DIALOG_STYLE_ + '">',
    menuLabel_('Что делает этот пункт'), '<p style="margin:0 0 14px">' + e(info.what) + '</p>',
    menuLabel_('Результат'),
    '<p style="margin:0 0 6px;font-weight:bold;color:' + (outcome.ok ? '#188038' : '#c5221f') + '">'
      + (outcome.ok ? '✓ Готово' : '✗ Не получилось') + '</p>'];
  outcome.lines.forEach(function (line) { h.push('<p style="margin:0 0 4px">' + e(line) + '</p>'); });
  if (outcome.link) {
    h.push('<p style="margin:10px 0 0"><a href="' + e(outcome.link.url) + '" target="_blank" '
      + 'onclick="setTimeout(function(){google.script.host.close()},500)">' + e(outcome.link.text) + '</a></p>',
      '<p style="margin:6px 0 0;font-size:12px;color:#5f6368;word-break:break-all">' + e(outcome.link.url) + '</p>');
  }
  h.push('</div>');
  return h.join('');
}

/**
 * The small window shown to the owner when the spreadsheet opens: a link to the app and where to find it later.
 * It does not block the sheet (Menu.js shows it modeless).
 */
function welcomeDialogHtml(url, newUrl) {
  var e = escapeHtml_;
  if (newUrl) return welcomeChoiceHtml_(url, newUrl);
  return ['<div style="' + MENU_DIALOG_STYLE_ + '">',
    '<p style="margin:0 0 12px">Здесь вы выставляете счёт арендатору: загружаете квитанцию ЕПД и фото счётчиков, '
      + 'проверяете цифры и скачиваете счёт.</p>',
    '<p style="margin:0 0 12px"><a href="' + e(url) + '" target="_blank" style="display:inline-block;padding:10px 16px;'
      + 'background:#1a73e8;color:#fff;text-decoration:none;border-radius:4px;font-weight:bold" '
      + 'onclick="setTimeout(function(){google.script.host.close()},500)">Открыть приложение RKS</a></p>',
    '<p style="margin:0;font-size:12px;color:#5f6368">Окно можно просто закрыть — таблицу оно не блокирует. '
      + 'Ссылка всегда есть в меню RKS → «Открыть приложение».</p>',
    '</div>'].join('');
}

/**
 * The welcome window once the new version is released: «помощник» is the default (big button, has the focus, so
 * Enter opens it); the old page is a small link under it.
 */
function welcomeChoiceHtml_(oldUrl, newUrl) {
  var e = escapeHtml_;
  var close = 'onclick="setTimeout(function(){google.script.host.close()},500)"';
  return ['<div style="' + MENU_DIALOG_STYLE_ + '">',
    '<p style="margin:0 0 12px">Здесь вы выставляете счёт арендатору. Помощник проведёт по шагам: квитанция, '
      + 'показания счётчиков, счёт — с подсказками на каждом шаге.</p>',
    '<p style="margin:0 0 10px"><a href="' + e(newUrl) + '" target="_blank" autofocus style="display:inline-block;'
      + 'padding:10px 16px;background:#1a73e8;color:#fff;text-decoration:none;border-radius:4px;font-weight:bold" '
      + close + '>Открыть помощник (новая версия)</a></p>',
    '<p style="margin:0 0 12px"><a href="' + e(oldUrl) + '" target="_blank" style="color:#1a73e8" ' + close
      + '>Старая версия</a> <span style="color:#5f6368">— прежняя страница, всё на одном экране</span></p>',
    '<p style="margin:0;font-size:12px;color:#5f6368">Окно можно просто закрыть — таблицу оно не блокирует. '
      + 'Обе ссылки есть в меню RKS: «Открыть новую версию (помощник)» и «Открыть приложение».</p>',
    '</div>'].join('');
}

/** Rough dialog height in pixels for the text it holds (HtmlService wants a number). */
function menuDialogHeight(info, outcome) {
  var textLines = Math.ceil(info.what.length / 62) + outcome.lines.reduce(function (n, l) { return n + Math.ceil(String(l).length / 62); }, 0);
  return Math.min(620, 210 + textLines * 21 + (outcome.link ? 70 : 0));
}

/** The help dialog: every menu item with what it does and what the person will see. */
function menuHelpHtml() {
  var e = escapeHtml_;
  var h = ['<div style="' + MENU_DIALOG_STYLE_ + '">', '<h3 style="margin:0 0 12px;font-size:17px">Меню RKS: что делает каждый пункт</h3>'];
  MENU_ITEMS.concat([MENU_HELP_ITEM]).forEach(function (item) {
    h.push('<h4 style="margin:14px 0 4px;font-size:15px">' + e(item.title) + '</h4>',
      '<p style="margin:0 0 4px">' + e(item.what) + '</p>',
      '<p style="margin:0;color:#5f6368"><b>Результат:</b> ' + e(item.result) + '</p>');
  });
  h.push('</div>');
  return h.join('');
}

/** "ноябрь 2025" … "ноябрь 2026" for a sorted list of YYYY-MM months. */
function monthSpanText(months) {
  if (!months.length) return '';
  return months.length === 1 ? monthNameRu(months[0]) : monthNameRu(months[0]) + ' — ' + monthNameRu(months[months.length - 1]);
}

/** "месяц / месяца / месяцев" for n. */
function monthsWord(n) {
  var a = n % 10;
  var b = n % 100;
  return b >= 11 && b <= 14 ? 'месяцев' : a === 1 ? 'месяц' : a >= 2 && a <= 4 ? 'месяца' : 'месяцев';
}

/** Outcome of «Перестроить отчёт» for the months now in the report. */
function rebuildReportOutcome(months) {
  if (!months.length) {
    return { ok: true, lines: ['В вкладках «ЕПД» и «Начисления» пока нет данных, поэтому отчёт пустой — только заголовки.'] };
  }
  return { ok: true, lines: ['Отчёт построен: ' + months.length + ' ' + monthsWord(months.length) + ' (' + monthSpanText(months) + ').',
    'Итоги по годам и диаграммы внизу вкладки «Отчёт» обновлены.'] };
}

/** Outcome of «Самопроверка отчёта»: issues = list of strings from reportSelfCheck, months = months in the report. */
function selfCheckOutcome(issues, months) {
  if (!issues.length) {
    return { ok: true, lines: ['Расхождений нет: итоги отчёта за ' + months.length + ' ' + monthsWord(months.length)
      + ' совпали с пересчётом из «ЕПД» и «Начислений».'] };
  }
  var shown = issues.slice(0, 10);
  var lines = ['Найдено расхождений: ' + issues.length + '.'].concat(shown);
  if (issues.length > shown.length) lines.push('… и ещё ' + (issues.length - shown.length) + '.');
  lines.push('Что делать: нажмите «Перестроить отчёт» и повторите проверку. Если расхождения остались, сообщите о них.');
  return { ok: false, lines: lines };
}

/** Outcome of «Обновить список файлов» from rebuildCatalog's counts. */
function rebuildCatalogOutcome(r) {
  var by = r.bySection || {};
  var lines = ['Список обновлён: файлов ' + r.total + ' (ЕПД — ' + (by['ЕПД'] || 0) + ', фото показаний — '
    + (by['Показания'] || 0) + ', счета — ' + (by['Счета'] || 0) + ').'];
  if (r.archive) lines.push('Из них только в папке «Архив»: ' + r.archive + '.');
  lines.push('Подробности — во вкладке «Файлы».');
  return { ok: true, lines: lines };
}

/** «Открыть новую версию (помощник)»: the beta link, or a note that the new version has not been released yet. */
function openWizardOutcome(url) {
  if (!url) {
    return { ok: false, lines: ['Новая версия ещё не выпущена: нет WIZARD_DEPLOYMENT_ID (npm run deploy:beta, см. README). '
      + 'Пользуйтесь пунктом «Открыть приложение».'] };
  }
  return { ok: true, lines: ['Ссылка на новую версию готова. Старая версия — в пункте «Открыть приложение».'],
    link: { url: url, text: 'Открыть новую версию RKS' } };
}
