// Catalog of every file the project keeps in Drive (pure; CatalogDrive.js scans Drive and writes the «Файлы» tab).
//
// An entry is one Drive file:
//   { section: 'ЕПД' | 'Показания' | 'Счета',   top-level folder of RKS (or of RKS/Архив)
//     folder:  'YYYY-MM-01' | 'YYYY-MM-DD' | <invoice ID>,
//     source:  'live' | 'archive',               RKS/<section>/… or RKS/Архив/<section>/…
//     name, id, mime, size (bytes), updated ('yyyy-MM-dd HH:mm'), url (view link),
//     note: the Drive description; for a reading photo the meter it shows («ХВС», «ГВС», «Электричество день» …) }
//
// Fallback rule: a file is looked up in the live folder first, and only if it is not there in the archive
// (same section, same dated folder, same file name). So the catalog links to the live copy when there is one.

var CATALOG_HEADERS = ['Название', 'Категория', 'Дата', 'Месяц', 'Папка', 'Источник', 'Тип', 'Размер, КБ',
  'Изменён', 'Открыть', 'Скачать', 'ID файла'];

// Order inside one date, and the category label of each section.
var CATALOG_SECTIONS = [
  { section: 'Счета', category: '🧾 Счёт арендатору (PDF)', color: '#e6f4ea' },
  { section: 'ЕПД', category: '📄 ЕПД (квитанция)', color: '#e8f0fe' },
  { section: 'Показания', category: '📷 Фото показаний', color: '#fef7e0' },
];

var CATALOG_SOURCE_LABEL = { live: '🟢 рабочая папка', archive: '📦 архив' };

// Look of the tab (applied by CatalogDrive.js).
var CATALOG_LOOK = { headerBg: '#1f3a5f', headerText: '#ffffff', tab: '#1f3a5f', liveText: '#202124', archiveText: '#80868b',
  otherBg: '#f1f3f4' };
// Column widths in pixels, in CATALOG_HEADERS order.
var CATALOG_WIDTHS = [300, 200, 95, 85, 200, 140, 130, 95, 135, 90, 90, 240];

/** Cell colors of one entry: the category cell by section, the whole row dimmed when it comes from the archive. */
function catalogLook(entry) {
  var meta = CATALOG_SECTIONS.filter(function (s) { return s.section === entry.section; })[0];
  return {
    categoryBg: meta ? meta.color : CATALOG_LOOK.otherBg,
    text: entry.source === 'archive' ? CATALOG_LOOK.archiveText : CATALOG_LOOK.liveText,
  };
}

/** Direct-download link of a Drive file (opens the browser download for the signed-in owner). */
function driveDownloadUrl(fileId) {
  return 'https://drive.google.com/uc?export=download&id=' + fileId;
}

function sectionIndex_(section) {
  for (var i = 0; i < CATALOG_SECTIONS.length; i++) if (CATALOG_SECTIONS[i].section === section) return i;
  return CATALOG_SECTIONS.length;
}

function isIsoDate_(s) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(s));
}

function withoutExt_(name) {
  return String(name).replace(/\.[A-Za-z0-9]{2,5}$/, '');
}

/** Human title: «ЕПД за ноябрь 2026», «Показания 20.11.2026 — ХВС», «Счёт 2026-11-20». */
function catalogTitle(entry) {
  var date = isIsoDate_(entry.folder) ? entry.folder : '';
  if (entry.section === 'ЕПД') return date ? 'ЕПД за ' + monthNameRu(monthOf(date)) : 'ЕПД — ' + entry.name;
  if (entry.section === 'Показания') {
    return ['Показания' + (date ? ' ' + formatDateRu(date) : ''), withoutExt_(entry.name)].join(' — ');
  }
  if (entry.section === 'Счета') return entry.folder ? 'Счёт ' + entry.folder : 'Счёт — ' + entry.name;
  return entry.name;
}

/**
 * Category of one file. A reading photo says which meter it shows, taken from `entry.note` (the Drive description):
 * «📷 Фото показаний (ХВС)». Notes on files of other sections are not shown.
 */
function catalogCategory(entry) {
  var meta = CATALOG_SECTIONS.filter(function (s) { return s.section === entry.section; })[0];
  var base = meta ? meta.category : entry.section;
  return entry.section === 'Показания' && entry.note ? base + ' (' + entry.note + ')' : base;
}

/** Excel/Sheets formula for a clickable cell. Text and URL are escaped for a double-quoted string. */
function hyperlinkFormula_(url, text) {
  var q = function (s) { return String(s).replace(/"/g, '""'); };
  return '=HYPERLINK("' + q(url) + '","' + q(text) + '")';
}

/**
 * One catalog row (see CATALOG_HEADERS). «Дата» is the dated folder (reading date, bill date, invoice ID);
 * «Месяц» is the bill month for ЕПД and the month of that date otherwise.
 */
function catalogRow(entry) {
  var meta = CATALOG_SECTIONS.filter(function (s) { return s.section === entry.section; })[0];
  var date = isIsoDate_(entry.folder) ? entry.folder : '';
  var path = [entry.source === 'archive' ? 'Архив' : '', entry.section, entry.folder].filter(String).join('/');
  return [
    catalogTitle(entry),
    catalogCategory(entry),
    date,
    date ? monthOf(date) : '',
    path,
    CATALOG_SOURCE_LABEL[entry.source] || entry.source,
    entry.mime || '',
    entry.size === null || entry.size === undefined ? '' : roundTo(entry.size / 1024, 1),
    entry.updated || '',
    entry.url ? hyperlinkFormula_(entry.url, 'Открыть') : '',
    entry.id ? hyperlinkFormula_(driveDownloadUrl(entry.id), 'Скачать') : '',
    entry.id || '',
  ];
}

/**
 * Merges live and archive entries: for the same section + folder + file name the live file wins, the archive one
 * is used only when the live folder doesn't have it. Newest date first, then section, then file name.
 */
function mergeCatalog(entries) {
  var byKey = {};
  entries.forEach(function (e) {
    var key = e.section + '|' + e.folder + '|' + e.name;
    var have = byKey[key];
    if (!have || (have.source === 'archive' && e.source === 'live')) byKey[key] = e;
  });
  return Object.keys(byKey).map(function (k) { return byKey[k]; }).sort(function (a, b) {
    var da = isIsoDate_(a.folder) ? a.folder : '';
    var db = isIsoDate_(b.folder) ? b.folder : '';
    if (da !== db) return da < db ? 1 : -1;
    var sa = sectionIndex_(a.section);
    var sb = sectionIndex_(b.section);
    if (sa !== sb) return sa - sb;
    return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
  });
}
