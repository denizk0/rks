// «Файлы» tab (Apps Script only): scans the RKS Drive folder and rewrites the catalog of all files.
// The rows are built by Catalog.js (pure). Live folders (ЕПД, Показания, Счета) are read first; the same
// section/date/file in Архив is used only when the live folder doesn't have it.

var CATALOG_TAB = 'Файлы';

/** Child folder by name, or null — unlike childFolder_ this never creates anything. */
function existingFolder_(parent, name) {
  if (!parent) return null;
  var it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : null;
}

/**
 * What a reading photo shows: the Drive description if it has one. A photo from the local inbox that has no
 * description yet gets it here, from INBOX_METERS (gas/InboxManifest.js, built from the labelled photo sets),
 * so the history is filled in by the next catalog refresh.
 */
function noteOf_(file, section, folder) {
  var note = file.getDescription() || '';
  if (!note && section === 'Показания' && typeof INBOX_METERS !== 'undefined' && INBOX_METERS) {
    var known = INBOX_METERS[section + '/' + folder + '/' + file.getName()];
    if (known) {
      file.setDescription(known);
      note = known;
    }
  }
  return note;
}

function entryOf_(file, section, folder, source) {
  return {
    section: section, folder: folder, source: source,
    name: file.getName(), id: file.getId(), mime: file.getMimeType(), size: file.getSize(),
    updated: Utilities.formatDate(file.getLastUpdated(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm'),
    url: file.getUrl(), note: noteOf_(file, section, folder),
  };
}

function entriesIn_(base, source, out) {
  CATALOG_SECTIONS.forEach(function (s) {
    var sectionFolder = existingFolder_(base, s.section);
    if (!sectionFolder) return;
    var loose = sectionFolder.getFiles();
    while (loose.hasNext()) out.push(entryOf_(loose.next(), s.section, '', source));
    var dated = sectionFolder.getFolders();
    while (dated.hasNext()) {
      var folder = dated.next();
      var files = folder.getFiles();
      while (files.hasNext()) out.push(entryOf_(files.next(), s.section, folder.getName(), source));
    }
  });
}

/** Every file under RKS/{ЕПД,Показания,Счета} (live) and RKS/Архив/{ЕПД,Показания,Счета} (archive). */
function listDriveEntries_(root) {
  var out = [];
  entriesIn_(root, 'live', out);
  entriesIn_(existingFolder_(root, 'Архив'), 'archive', out);
  return out;
}

/** Header, banding, category colors, dimmed archive rows, widths, filter. Purely cosmetic. */
function styleCatalog_(sh, entries, count) {
  var width = CATALOG_HEADERS.length;
  var L = CATALOG_LOOK;
  sh.getRange(1, 1, 1, width).setValues([CATALOG_HEADERS])
    .setBackground(L.headerBg).setFontColor(L.headerText).setFontWeight('bold')
    .setHorizontalAlignment('left').setVerticalAlignment('middle');
  sh.setRowHeight(1, 32);
  sh.setFrozenRows(1);
  sh.setTabColor(L.tab);
  sh.setHiddenGridlines(true);
  CATALOG_WIDTHS.forEach(function (w, i) { sh.setColumnWidth(i + 1, w); });
  sh.getRange(1, 10).setNote('Открыть файл в Google Drive');
  sh.getRange(1, 11).setNote('Прямая ссылка: файл сразу скачивается');
  if (!count) return;
  var body = sh.getRange(2, 1, count, width);
  body.setVerticalAlignment('middle').setFontColor(L.liveText);
  body.applyRowBanding(SpreadsheetApp.BandingTheme.LIGHT_GREY, false, false);
  sh.getRange(2, 3, count, 2).setHorizontalAlignment('center');
  sh.getRange(2, 8, count, 1).setHorizontalAlignment('right');
  sh.getRange(2, 10, count, 2).setHorizontalAlignment('center');
  var looks = entries.map(catalogLook);
  sh.getRange(2, 2, count, 1).setBackgrounds(looks.map(function (l) { return [l.categoryBg]; }));
  sh.getRange(2, 1, count, width).setFontColors(looks.map(function (l) {
    var row = [];
    for (var i = 0; i < width; i++) row.push(l.text);
    return row;
  }));
  sh.getRange(2, 10, count, 2).setFontColor('#1a73e8');
  // The file ID is only a technical column: small and grey.
  sh.getRange(2, width, count, 1).setFontColor(L.archiveText).setFontSize(8);
  sh.getRange(1, 1, count + 1, width).createFilter();
}

/** Rewrites the «Файлы» tab from Drive. Returns {total, live, archive, bySection} — what the tab now lists. */
function rebuildCatalog(ss) {
  var entries = mergeCatalog(listDriveEntries_(rksRootFolder_()));
  var rows = entries.map(function (e) {
    var row = catalogRow(e);
    row[2] = isoToDate_(row[2]);
    return row;
  });
  var sh = ss.getSheetByName(CATALOG_TAB) || ss.insertSheet(CATALOG_TAB);
  var filter = sh.getFilter();
  if (filter) filter.remove();
  sh.getBandings().forEach(function (b) { b.remove(); });
  sh.clear();
  var width = CATALOG_HEADERS.length;
  if (rows.length) {
    sh.getRange(2, 4, rows.length, 1).setNumberFormat('@');
    sh.getRange(2, 3, rows.length, 1).setNumberFormat(DATE_FMT);
    sh.getRange(2, 8, rows.length, 1).setNumberFormat('0.0');
    sh.getRange(2, 1, rows.length, width).setValues(rows);
  }
  styleCatalog_(sh, entries, rows.length);
  var bySection = {};
  CATALOG_SECTIONS.forEach(function (s) {
    bySection[s.section] = entries.filter(function (e) { return e.section === s.section; }).length;
  });
  return {
    total: entries.length,
    live: entries.filter(function (e) { return e.source === 'live'; }).length,
    archive: entries.filter(function (e) { return e.source === 'archive'; }).length,
    bySection: bySection,
  };
}
