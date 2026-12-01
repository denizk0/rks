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
      createFile(blob) {
        const file = { getUrl: () => 'https://drive/file/' + (++n), getName: () => blob.getName(), blob, description: '',
          getDescription() { return this.description; }, setDescription(d) { this.description = d; } };
        this.files.push(file);
        return file;
      },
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
  assert.deepEqual([...names(rks)].sort(), ['ЕПД', 'Показания', 'Счета'], 'no Архив folder is created any more');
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

test('organizeDrive creates the dated folders of the local inbox in the live sections, once', () => {
  const { g, d } = setup();
  vm.runInContext('var INBOX_MANIFEST = { "ЕПД": { "2025-11-01": {}, "2025-12-01": {} }, "Показания": { "2025-08-18": {} }, "Счета": {} };', g);
  const first = g.organizeDrive();
  const rks = d.top.folders.find(f => f.name === 'RKS');
  assert.deepEqual(names(rks.folders.find(f => f.name === 'ЕПД')), ['2025-11-01', '2025-12-01']);
  assert.deepEqual(names(rks.folders.find(f => f.name === 'Показания')), ['2025-08-18']);
  assert.deepEqual(names(rks.folders.find(f => f.name === 'Счета')), []);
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
    readings: { date: '2026-11-20', photos: [{ base64: 'a', name: '5188375254861031549.jpg', meter: 'cold' },
      { base64: 'b', name: 'IMG_0042.jpg', meter: 'hot' }, { base64: 'c', name: '5188375254861031551.jpg', meter: 'day' },
      { base64: 'd', name: 'IMG_0042.jpg', meter: 'night' }] },
    pdf: { getName: () => 'Счёт ЖКУ 2026-11-20.pdf' },
  });
  const rks = d.top.folders.find(f => f.name === 'RKS');
  assert.deepEqual(fileNames(find(rks, 'Счета', '2026-11-20')), ['Счёт ЖКУ 2026-11-20.pdf']);
  assert.deepEqual(fileNames(find(rks, 'ЕПД', '2026-11-01')), ['ЕПД Мск_long.pdf']);
  assert.deepEqual(fileNames(find(rks, 'Показания', '2026-11-20')),
    ['5188375254861031549.jpg', 'IMG_0042.jpg', '5188375254861031551.jpg', 'IMG_0042 (2).jpg'],
    'photos keep the names they were uploaded with; a repeated name gets « (2)»');
  assert.deepEqual([...find(rks, 'Показания', '2026-11-20').files.map(f => f.getDescription())],
    ['ХВС', 'ГВС', 'Электричество день', 'Электричество ночь'], 'each photo says which meter it shows');
  assert.equal(find(rks, 'Архив'), undefined, 'the app never writes to the archive');
  assert.ok(out.pdfUrl && out.folderUrl && out.billFileUrl && out.photosUrl);
});

test('new uploads go to the live folders even when the matching Архив folders already exist', () => {
  const { g, d } = setup();
  g.organizeDrive();
  const rks = d.top.folders.find(f => f.name === 'RKS');
  rks.createFolder('Архив').createFolder('ЕПД').createFolder('2026-11-01');
  find(rks, 'Архив').createFolder('Показания').createFolder('2026-11-20');
  g.saveInvoiceFiles('2026-11-20', {
    bill: { month: '2026-11', name: 'ЕПД.pdf', base64: 'x' },
    readings: { date: '2026-11-20', photos: [{ base64: 'a', name: 'IMG_1.jpg', meter: 'cold' }] },
    pdf: { getName: () => 'Счёт.pdf' },
  });
  assert.deepEqual(fileNames(find(rks, 'ЕПД', '2026-11-01')), ['ЕПД.pdf']);
  assert.deepEqual(fileNames(find(rks, 'Показания', '2026-11-20')), ['IMG_1.jpg']);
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

test('photoFileNames keeps uploaded names; a missing name is «Фото N», a repeated one gets « (2)»', () => {
  const g = loadGas();
  const n = g.photoFileNames([
    { name: 'IMG_0001.jpg', meter: 'cold' }, { name: 'IMG_0001.jpg' }, { name: 'img_0001.JPG' }, { meter: 'unknown' },
    { mimeType: 'image/png' }, { name: 'a/b\\c.jpg' }, { name: 'no-extension', mimeType: 'image/png' }, { name: '  ' },
  ]);
  assert.equal([...n].join('|'),
    'IMG_0001.jpg|IMG_0001 (2).jpg|img_0001 (3).JPG|Фото 4.jpg|Фото 5.png|abc.jpg|no-extension.png|Фото 8.jpg');
});

test('meterNote names the meter; a photo of an unknown meter gets no description', () => {
  const g = loadGas();
  assert.deepEqual(['cold', 'hot', 'day', 'night', 'unknown', undefined].map(k => g.meterNote(k)),
    ['ХВС', 'ГВС', 'Электричество день', 'Электричество ночь', '', '']);
  const { g: g2, d } = setup();
  g2.saveInvoiceFiles('2026-11-20', { bill: null, pdf: { getName: () => 'a.pdf' },
    readings: { date: '2026-11-20', photos: [{ base64: 'a', name: 'IMG_1.jpg', meter: 'unknown' }, { base64: 'b', name: 'IMG_2.jpg' }] } });
  const rks = d.top.folders.find(f => f.name === 'RKS');
  assert.deepEqual([...find(rks, 'Показания', '2026-11-20').files.map(f => f.getDescription())], ['', '']);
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
