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
      createFile(blob) { const file = { getUrl: () => 'https://drive/file/' + (++n), blob }; this.files.push(file); return file; },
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
  g.Utilities = { newBlob: (bytes, type, name) => ({ bytes, type, name }), base64Decode: s => s };
  return { g, d, props };
}

const names = f => f.folders.map(x => x.name);

test('organizeDrive creates RKS, the tree, and moves the sheet in', () => {
  const { g, d, props } = setup();
  const r = g.organizeDrive();
  const rks = d.top.folders.find(f => f.name === 'RKS');
  assert.ok(rks);
  assert.equal(props.DRIVE_FOLDER_ID, rks.id);
  assert.deepEqual([...names(rks)].sort(), ['Архив', 'Счета']);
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

test('saveInvoiceFiles writes into RKS/Счета/<ID>', () => {
  const { g, d } = setup();
  const out = g.saveInvoiceFiles('2026-11-20', { photos: [{ base64: 'x' }], pdf: { name: 'a.pdf' } });
  const rks = d.top.folders.find(f => f.name === 'RKS');
  const inv = rks.folders.find(f => f.name === 'Счета').folders.find(f => f.name === '2026-11-20');
  assert.equal(inv.files.length, 2);
  assert.ok(out.pdfUrl && out.folderUrl);
});
