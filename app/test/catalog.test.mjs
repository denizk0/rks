// «Файлы» catalog: pure row building / merging, and the Drive scan against an in-memory fake of DriveApp.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { loadGas } from './gas-context.mjs';

const entry = (o) => ({ section: 'ЕПД', folder: '2026-11-01', source: 'live', name: 'a.pdf', id: 'id1',
  mime: 'application/pdf', size: 2048, updated: '2026-11-30 10:00', url: 'https://drive/view/id1', ...o });

test('catalogRow: title, category, dates, path, view and download links', () => {
  const g = loadGas();
  const row = g.catalogRow(entry());
  assert.equal(row[0], 'ЕПД за ноябрь 2026');
  assert.equal(row[1], '📄 ЕПД (квитанция)');
  assert.equal(row[2], '2026-11-01');
  assert.equal(row[3], '2026-11');
  assert.equal(row[4], 'ЕПД/2026-11-01');
  assert.equal(row[5], '🟢 рабочая папка');
  assert.equal(row[7], 2);
  assert.equal(row[9], '=HYPERLINK("https://drive/view/id1","Открыть")');
  assert.equal(row[10], '=HYPERLINK("https://drive.google.com/uc?export=download&id=id1","Скачать")');
  assert.equal(row[11], 'id1');
  assert.equal(g.CATALOG_HEADERS.length, row.length);
});

test('catalogRow: photos, invoice PDF, archive path and loose files', () => {
  const g = loadGas();
  assert.equal(g.catalogRow(entry({ section: 'Показания', folder: '2026-11-20', name: 'ГВС (носитель).jpg' }))[0],
    'Показания 20.11.2026 — ГВС (носитель)');
  const inv = g.catalogRow(entry({ section: 'Счета', folder: '2026-11-20', name: 'Счёт ЖКУ 2026-11-20.pdf' }));
  assert.equal(inv[0], 'Счёт 2026-11-20');
  assert.equal(inv[1], '🧾 Счёт арендатору (PDF)');
  const arch = g.catalogRow(entry({ source: 'archive' }));
  assert.equal(arch[4], 'Архив/ЕПД/2026-11-01');
  assert.equal(arch[5], '📦 архив');
  const loose = g.catalogRow(entry({ folder: '', name: 'stray.pdf' }));
  assert.equal(loose[0], 'ЕПД — stray.pdf');
  assert.equal(loose[2], '');
  assert.equal(loose[4], 'ЕПД');
});

test('hyperlink formula escapes double quotes', () => {
  const g = loadGas();
  assert.equal(g.hyperlinkFormula_('http://x/"y', 'a"b'), '=HYPERLINK("http://x/""y","a""b")');
});

test('mergeCatalog: live copy wins over the archive copy, archive fills the gaps', () => {
  const g = loadGas();
  const merged = g.mergeCatalog([
    entry({ source: 'archive', name: 'same.pdf', id: 'arch-same' }),
    entry({ source: 'live', name: 'same.pdf', id: 'live-same' }),
    entry({ source: 'archive', name: 'only-archive.pdf', id: 'arch-only' }),
    entry({ source: 'live', name: 'only-live.pdf', id: 'live-only' }),
    entry({ source: 'archive', folder: '2025-12-01', name: 'old.pdf', id: 'old' }),
  ]);
  const byName = Object.fromEntries(merged.map(e => [e.name, e]));
  assert.equal(merged.length, 4);
  assert.equal(byName['same.pdf'].id, 'live-same');
  assert.equal(byName['only-archive.pdf'].source, 'archive');
  assert.equal(byName['only-live.pdf'].source, 'live');
  assert.equal(byName['old.pdf'].source, 'archive');
});

test('mergeCatalog sorts newest date first, then Счета, ЕПД, Показания, then name', () => {
  const g = loadGas();
  const merged = g.mergeCatalog([
    entry({ section: 'Показания', folder: '2026-11-20', name: 'ХВС.jpg' }),
    entry({ section: 'ЕПД', folder: '2026-11-01', name: 'b.pdf' }),
    entry({ section: 'Счета', folder: '2026-11-20', name: 'p.pdf' }),
    entry({ section: 'Показания', folder: '2026-11-20', name: 'ГВС.jpg' }),
    entry({ section: 'Показания', folder: '2026-12-20', name: 'ХВС.jpg' }),
  ]);
  assert.deepEqual([...merged.map(e => e.section + ' ' + e.folder + ' ' + e.name)], [
    'Показания 2026-12-20 ХВС.jpg', 'Счета 2026-11-20 p.pdf', 'Показания 2026-11-20 ГВС.jpg',
    'Показания 2026-11-20 ХВС.jpg', 'ЕПД 2026-11-01 b.pdf']);
});

// ---- Drive scan ----

function fakeTree() {
  let n = 0;
  const mkFolder = (name, parent) => {
    const f = {
      name, folders: [], files: [],
      getName() { return this.name; },
      getFoldersByName(nm) { const hit = this.folders.filter(x => x.name === nm); let i = 0; return { hasNext: () => i < hit.length, next: () => hit[i++] }; },
      getFolders() { let i = 0; const a = this.folders; return { hasNext: () => i < a.length, next: () => a[i++] }; },
      getFiles() { let i = 0; const a = this.files; return { hasNext: () => i < a.length, next: () => a[i++] }; },
      add(nm) { return mkFolder(nm, this); },
      put(nm, size = 1024, description = '') {
        const id = 'file' + (++n);
        const file = { description, getName: () => nm, getId: () => id, getMimeType: () => 'application/pdf', getSize: () => size,
          getLastUpdated: () => new Date(Date.UTC(2026, 10, 30, 7, 5)), getUrl: () => 'https://drive/view/' + id,
          getDescription() { return this.description; }, setDescription(d) { this.description = d; } };
        this.files.push(file);
        return id;
      },
    };
    if (parent) parent.folders.push(f);
    return f;
  };
  return mkFolder('RKS', null);
}

function fakeSheet() {
  const sh = {
    cleared: 0, frozen: 0, cells: {}, formats: [], backgrounds: null, fontColors: null, filters: 0,
    clear() { this.cleared++; this.cells = {}; return this; },
    setFrozenRows(n) { this.frozen = n; },
    getFilter() { return null; },
    getBandings() { return []; },
    getRange(r, c, nr, nc) {
      const self = this;
      const range = {
        setValues(v) { v.forEach((row, i) => row.forEach((x, j) => { self.cells[(r + i) + ',' + (c + j)] = x; })); return proxy; },
        setNumberFormat(f) { self.formats.push([r, c, nr, nc, f]); return proxy; },
        setBackgrounds(b) { if (c === 2) self.backgrounds = b.map(x => x[0]); return proxy; },
        setFontColors(f) { self.fontColors = f.map(x => x[0]); return proxy; },
        createFilter() { self.filters++; return proxy; },
      };
      // cosmetic setters (setBackground, setFontColor, applyRowBanding, setNote …) just chain
      const proxy = new Proxy(range, { get: (t, k) => k in t ? t[k] : () => proxy });
      return proxy;
    },
  };
  // cosmetic sheet methods (setRowHeight, setColumnWidth, setTabColor, setHiddenGridlines …) are no-ops
  return new Proxy(sh, { get: (t, k) => k in t ? t[k] : () => undefined });
}

function setup(root) {
  const g = loadGas();
  g.rksRootFolder_ = () => root;
  g.Utilities = { formatDate: (d, tz, f) => '2026-11-30 10:05' };
  g.Session = { getScriptTimeZone: () => 'Europe/Moscow' };
  g.SpreadsheetApp = { BandingTheme: { LIGHT_GREY: 'LIGHT_GREY' } };
  const sheet = fakeSheet();
  const ss = { sheet, getSheetByName: () => sheet, insertSheet: () => sheet };
  return { g, ss, sheet };
}

test('rebuildCatalog lists live files and falls back to the archive for what is missing', () => {
  const root = fakeTree();
  const epd = root.add('ЕПД');
  epd.add('2026-11-01').put('live-nov.pdf');
  const arch = root.add('Архив');
  const archEpd = arch.add('ЕПД');
  archEpd.add('2026-11-01').put('live-nov.pdf'); // duplicate of the live file
  archEpd.add('2025-12-01').put('old-dec.pdf'); // only in the archive
  arch.add('Показания').add('2025-08-18').put('ХВС.jpg');
  root.add('Показания').add('2026-11-20').put('ХВС.jpg');
  root.add('Счета').add('2026-11-20').put('Счёт ЖКУ 2026-11-20.pdf');

  const { g, ss, sheet } = setup(root);
  const r = g.rebuildCatalog(ss);
  assert.deepEqual({ ...r, bySection: { ...r.bySection } },
    { total: 5, live: 3, archive: 2, bySection: { 'Счета': 1, 'ЕПД': 2, 'Показания': 2 } });

  const cell = (row, col) => sheet.cells[row + ',' + col];
  assert.equal(sheet.cleared, 1);
  assert.equal(cell(1, 1), 'Название');
  // Row 2.. sorted newest first: the invoice and photo of 2026-11-20, then the 2026-11-01 bill, then the archive.
  assert.equal(cell(2, 1), 'Счёт 2026-11-20');
  assert.equal(cell(3, 1), 'Показания 20.11.2026 — ХВС');
  assert.equal(cell(4, 1), 'ЕПД за ноябрь 2026');
  assert.equal(cell(4, 6), '🟢 рабочая папка', 'the live copy of the bill is listed, not the archive duplicate');
  assert.equal(cell(5, 1), 'ЕПД за декабрь 2025');
  assert.equal(cell(5, 5), 'Архив/ЕПД/2025-12-01');
  assert.equal(cell(5, 6), '📦 архив');
  assert.equal(cell(6, 1), 'Показания 18.08.2025 — ХВС');
  assert.equal(cell(6, 6), '📦 архив');
  assert.equal(cell(7, 1), undefined);
  assert.ok(cell(5, 11).startsWith('=HYPERLINK("https://drive.google.com/uc?export=download&id=file'));
  assert.equal(Object.prototype.toString.call(cell(2, 3)), '[object Date]', 'the date column holds real dates');
  // Eye candy: category cells colored by section, archive rows dimmed, a filter over the table.
  assert.deepEqual([...sheet.backgrounds], ['#e6f4ea', '#fef7e0', '#e8f0fe', '#e8f0fe', '#fef7e0']);
  assert.deepEqual([...sheet.fontColors], ['#202124', '#202124', '#202124', '#80868b', '#80868b']);
  assert.equal(sheet.filters, 1);
});

test('rebuildCatalog works with no archive folder and an empty tree', () => {
  const root = fakeTree();
  const { g, ss, sheet } = setup(root);
  const r = g.rebuildCatalog(ss);
  assert.deepEqual({ ...r, bySection: { ...r.bySection } },
    { total: 0, live: 0, archive: 0, bySection: { 'Счета': 0, 'ЕПД': 0, 'Показания': 0 } });
  assert.equal(sheet.cells['1,1'], 'Название');
  assert.equal(sheet.cells['2,1'], undefined);
});

test('catalogCategory: a reading photo names its meter; notes on other files are not shown', () => {
  const g = loadGas();
  const photo = o => entry({ section: 'Показания', folder: '2026-11-20', name: '1.jpg', ...o });
  assert.equal(g.catalogCategory(photo({ note: 'ХВС' })), '📷 Фото показаний (ХВС)');
  assert.equal(g.catalogCategory(photo({ note: 'Электричество ночь' })), '📷 Фото показаний (Электричество ночь)');
  assert.equal(g.catalogCategory(photo({ note: '' })), '📷 Фото показаний');
  assert.equal(g.catalogCategory(photo({ note: undefined })), '📷 Фото показаний');
  assert.equal(g.catalogCategory(entry({ note: 'что-то своё' })), '📄 ЕПД (квитанция)');
  assert.equal(g.catalogRow(photo({ note: 'ГВС' }))[1], '📷 Фото показаний (ГВС)');
});

test('rebuildCatalog shows the meter from the Drive description and fills in missing ones from INBOX_METERS', () => {
  const root = fakeTree();
  const day = root.add('Показания').add('2026-11-20');
  day.put('5188375254861031549.jpg', 100, 'ХВС'); // already described (an app upload)
  day.put('5188375254861031550.jpg', 100); // no description yet: known from the local labels
  day.put('IMG_0001.jpg', 100); // no description, no label
  root.add('ЕПД').add('2026-11-01').put('bill.pdf', 100, 'моя заметка');
  const { g, ss, sheet } = setup(root);
  vm.runInContext('var INBOX_METERS = { "Показания/2026-11-20/5188375254861031550.jpg": "ГВС" };', g);
  g.rebuildCatalog(ss);
  const categoryOf = title => {
    for (let r = 2; sheet.cells[r + ',1'] !== undefined; r++) if (sheet.cells[r + ',1'] === title) return sheet.cells[r + ',2'];
    return undefined;
  };
  assert.equal(categoryOf('Показания 20.11.2026 — 5188375254861031549'), '📷 Фото показаний (ХВС)');
  assert.equal(categoryOf('Показания 20.11.2026 — 5188375254861031550'), '📷 Фото показаний (ГВС)');
  assert.equal(categoryOf('Показания 20.11.2026 — IMG_0001'), '📷 Фото показаний');
  assert.equal(categoryOf('ЕПД за ноябрь 2026'), '📄 ЕПД (квитанция)');
  assert.equal(day.files[1].getDescription(), 'ГВС', 'the description was written to the Drive file');
  assert.equal(day.files[2].getDescription(), '', 'a photo without a label stays undescribed');
});

test('isoToDate_ builds the date at noon so a sheet in another time zone still shows the same day', () => {
  const g = loadGas();
  const d = g.isoToDate_('2026-11-20');
  assert.equal(d.getFullYear(), 2026);
  assert.equal(d.getMonth(), 10);
  assert.equal(d.getDate(), 20);
  assert.equal(d.getHours(), 12);
  assert.equal(g.isoToDate_('not a date'), 'not a date');
  assert.equal(g.isoToDate_(''), '');
});
