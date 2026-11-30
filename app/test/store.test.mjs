// Drive layout: organizeDrive() and saveInvoiceFiles() against an in-memory fake of DriveApp.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { loadGas } from './gas-context.mjs';

function fakeDrive({ sheetParent = null, existingRks = false } = {}) {
  let n = 0;
  const folders = new Map(); // id -> folder
  const mkFolder = (name, parent) => {
    const f = {
      id: 'f' + (++n), name, parent, folders: [], files: [],
      getId() { return this.id; }, getName() { return this.name; }, getUrl() { return 'https://drive/' + this.id; },
      getFoldersByName(nm) { const hit = this.folders.filter(x => x.name === nm); let i = 0; return { hasNext: () => i < hit.length, next: () => hit[i++] }; },
      createFolder(nm) { return mkFolder(nm, this); },
      createFile(blob) { const file = { getUrl: () => 'https://drive/file/' + (++n), getName: () => blob.getName(), blob }; this.files.push(file); return file; },
      getFilesByName(nm) { const hit = this.files.filter(x => x.getName() === nm); let i = 0; return { hasNext: () => i < hit.length, next: () => hit[i++] }; },
    };
    folders.set(f.id, f);
    if (parent) parent.folders.push(f);
    return f;
  };
  const top = mkFolder('My Drive', null);
  const rks = existingRks ? mkFolder('RKS', top) : null;
  const sheet = {
    parents: [sheetParent === 'rks' ? rks : top],
    moved: 0,
    getParents() { let i = 0; const p = this.parents; return { hasNext: () => i < p.length, next: () => p[i++] }; },
    moveTo(folder) { this.parents = [folder]; this.moved++; },
  };
  const DriveApp = {
    getFolderById(id) { if (!folders.has(id)) throw new Error('not found'); return folders.get(id); },
    getFileById() { return sheet; },
    createFolder(nm) { return mkFolder(nm, top); },
    getFoldersByName(nm) { const hit = [...folders.values()].filter(x => x.name === nm && x.parent); let i = 0; return { hasNext: () => i < hit.length, next: () => hit[i++] }; },
  };
  return { DriveApp, sheet, top, folders };
}

function setup(opts) {
  const g = loadGas();
  const d = fakeDrive(opts);
  const props = {};
  g.DriveApp = d.DriveApp;
  g.PropertiesService = { getScriptProperties: () => ({ getProperty: k => props[k] || null, setProperty: (k, v) => { props[k] = v; } }) };
  g.Utilities = { newBlob: (bytes, type, name) => ({ bytes, type, getName: () => name }), base64Decode: s => s };
  return { g, d, props };
}

const names = f => f.folders.map(x => x.name);

test('organizeDrive creates RKS, the tree, and moves the sheet in', () => {
  const { g, d, props } = setup();
  const r = g.organizeDrive();
  const rks = d.top.folders.find(f => f.name === 'RKS');
  assert.ok(rks);
  assert.equal(props.DRIVE_FOLDER_ID, rks.id);
  assert.deepEqual([...names(rks)].sort(), ['Архив', 'ЕПД', 'Показания', 'Счета']);
  const archive = rks.folders.find(f => f.name === 'Архив');
  assert.deepEqual([...names(archive)].sort(), ['ЕПД', 'Показания']);
  assert.equal(d.sheet.parents[0], rks);
  assert.equal(r.movedSheet, true);
});

test('organizeDrive reuses an existing RKS folder and is idempotent', () => {
  const { g, d } = setup({ existingRks: true });
  g.organizeDrive();
  const again = g.organizeDrive();
  assert.equal(d.top.folders.filter(f => f.name === 'RKS').length, 1);
  assert.equal(d.sheet.moved, 1);
  assert.equal(again.movedSheet, false);
  assert.equal(again.done.length, 0);
});

test('a sheet that already sits in an RKS folder makes that folder the root', () => {
  const { g, d } = setup({ existingRks: true, sheetParent: 'rks' });
  const r = g.organizeDrive();
  assert.equal(d.sheet.moved, 0);
  assert.equal(r.movedSheet, false);
});

test('organizeDrive creates the dated archive folders from ARCHIVE_FOLDERS, once', () => {
  const { g, d } = setup();
  vm.runInContext('var ARCHIVE_FOLDERS = { bills: ["2025-11-01", "2025-12-01"], readings: ["2025-08-18"] };', g);
  const first = g.organizeDrive();
  const rks = d.top.folders.find(f => f.name === 'RKS');
  const archive = rks.folders.find(f => f.name === 'Архив');
  assert.deepEqual(names(archive.folders.find(f => f.name === 'ЕПД')), ['2025-11-01', '2025-12-01']);
  assert.deepEqual(names(archive.folders.find(f => f.name === 'Показания')), ['2025-08-18']);
  assert.ok(first.done.some(s => s.includes('ЕПД') && s.includes('2')));
  const again = g.organizeDrive();
  assert.equal(again.done.length, 0);
});

const find = (folder, ...path) => path.reduce((f, nm) => f && f.folders.find(x => x.name === nm), folder);
const fileNames = f => f.files.map(x => x.getName());

test('saveInvoiceFiles puts bill, photos and PDF into their own dated folders', () => {
  const { g, d } = setup();
  const out = g.saveInvoiceFiles('2026-11-20', {
    bill: { month: '2026-11', name: 'ЕПД Мск_long.pdf', base64: 'x' },
    readings: { date: '2026-11-20', photos: [{ base64: 'a', meter: 'cold' }, { base64: 'b', meter: 'hot' },
      { base64: 'c', meter: 'day' }, { base64: 'd', meter: 'night' }] },
    pdf: { getName: () => 'Счёт ЖКУ 2026-11-20.pdf' },
  });
  const rks = d.top.folders.find(f => f.name === 'RKS');
  assert.deepEqual(fileNames(find(rks, 'Счета', '2026-11-20')), ['Счёт ЖКУ 2026-11-20.pdf']);
  assert.deepEqual(fileNames(find(rks, 'ЕПД', '2026-11-01')), ['ЕПД Мск_long.pdf']);
  assert.deepEqual(fileNames(find(rks, 'Показания', '2026-11-20')),
    ['ХВС.jpg', 'ГВС (носитель).jpg', 'Электричество день.jpg', 'Электричество ночь.jpg']);
  assert.equal(find(rks, 'Архив'), undefined, 'the app never writes to the archive');
  assert.ok(out.pdfUrl && out.folderUrl && out.billFileUrl && out.photosUrl);
});

test('new uploads go to the live folders even when the matching Архив folders already exist', () => {
  const { g, d } = setup();
  vm.runInContext('var ARCHIVE_FOLDERS = { bills: ["2026-11-01"], readings: ["2026-11-20"] };', g);
  g.organizeDrive();
  g.saveInvoiceFiles('2026-11-20', {
    bill: { month: '2026-11', name: 'ЕПД.pdf', base64: 'x' },
    readings: { date: '2026-11-20', photos: [{ base64: 'a', meter: 'cold' }] },
    pdf: { getName: () => 'Счёт.pdf' },
  });
  const rks = d.top.folders.find(f => f.name === 'RKS');
  assert.deepEqual(fileNames(find(rks, 'ЕПД', '2026-11-01')), ['ЕПД.pdf']);
  assert.deepEqual(fileNames(find(rks, 'Показания', '2026-11-20')), ['ХВС.jpg']);
  assert.equal(find(rks, 'Архив', 'ЕПД', '2026-11-01').files.length, 0, 'Архив/ЕПД stays untouched');
  assert.equal(find(rks, 'Архив', 'Показания', '2026-11-20').files.length, 0, 'Архив/Показания stays untouched');
});

test('saveInvoiceFiles without bill or readings creates only the invoice folder', () => {
  const { g, d } = setup();
  const out = g.saveInvoiceFiles('2026-12-21', { bill: null, readings: null, pdf: { getName: () => 'a.pdf' } });
  const rks = d.top.folders.find(f => f.name === 'RKS');
  assert.deepEqual([...names(rks)], ['Счета']);
  assert.equal(out.billFileUrl, '');
  assert.equal(out.photosUrl, '');
});

test('saveInvoiceFiles is idempotent: a retry does not duplicate files', () => {
  const { g, d } = setup();
  const files = () => ({
    bill: { month: '2026-11', name: 'b.pdf', base64: 'x' },
    readings: { date: '2026-11-20', photos: [{ base64: 'a', meter: 'cold' }] },
    pdf: { getName: () => 'p.pdf' },
  });
  g.saveInvoiceFiles('2026-11-20', files());
  g.saveInvoiceFiles('2026-11-20', files());
  const rks = d.top.folders.find(f => f.name === 'RKS');
  assert.equal(find(rks, 'ЕПД', '2026-11-01').files.length, 1);
  assert.equal(find(rks, 'Показания', '2026-11-20').files.length, 1);
  assert.equal(find(rks, 'Счета', '2026-11-20').files.length, 1);
});

test('photoFileNames: meter names, duplicates and unknowns fall back to «Фото N»', () => {
  const g = loadGas();
  const n = g.photoFileNames([
    { meter: 'cold', mimeType: 'image/jpeg' }, { meter: 'cold' }, { meter: 'unknown' }, { mimeType: 'image/png' }, { meter: 'night', mimeType: 'image/png' },
  ]);
  assert.equal(n.join('|'), 'ХВС.jpg|Фото 2.jpg|Фото 3.jpg|Фото 4.png|Электричество ночь.png');
});

test('billFolderName / readingsFolderName follow the inbox conventions', () => {
  const g = loadGas();
  assert.equal(g.billFolderName('2026-11'), '2026-11-01');
  assert.equal(g.readingsFolderName('2026-11-20'), '2026-11-20');
});

test('driveFilesFor_: the bill file goes up only for a month the sheet does not have; photos only with readings', () => {
  const g = loadGas();
  const bill = { month: '2026-11' };
  const payload = { bill, billFile: { name: 'b.pdf', base64: 'x' }, photos: [{ base64: 'a', meter: 'cold' }],
    readings: { date: '2026-11-20', cold: 1, hot: 1, day: 1, night: 1 } };
  const fresh = g.driveFilesFor_({ bills: [] }, payload, 'PDF');
  assert.equal(fresh.bill.month, '2026-11');
  assert.equal(fresh.readings.date, '2026-11-20');
  assert.equal(fresh.readings.photos.length, 1);
  const known = g.driveFilesFor_({ bills: [{ month: '2026-11' }] }, payload, 'PDF');
  assert.equal(known.bill, null);
  const noReadings = g.driveFilesFor_({ bills: [] }, { ...payload, readings: null }, 'PDF');
  assert.equal(noReadings.readings, null);
});
