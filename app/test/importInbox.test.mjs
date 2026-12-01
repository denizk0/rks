// History import: copyArchiveToLive() against an in-memory Drive, and the inbox manifest tool.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadGas } from './gas-context.mjs';
import { inboxManifestSource, datedFiles } from '../tools/make-inbox-manifest.mjs';

function folder(name) {
  const f = {
    name, folders: [], files: [],
    getName() { return this.name; },
    getFoldersByName(nm) { const hit = this.folders.filter(x => x.name === nm); let i = 0; return { hasNext: () => i < hit.length, next: () => hit[i++] }; },
    getFolders() { let i = 0; const a = this.folders; return { hasNext: () => i < a.length, next: () => a[i++] }; },
    getFilesByName(nm) { const hit = this.files.filter(x => x.getName() === nm); let i = 0; return { hasNext: () => i < hit.length, next: () => hit[i++] }; },
    getFiles() { let i = 0; const a = this.files; return { hasNext: () => i < a.length, next: () => a[i++] }; },
    createFolder(nm) { const c = folder(nm); this.folders.push(c); return c; },
    add(nm) { return this.createFolder(nm); },
    put(nm, size) { const file = makeFile(nm, size); this.files.push(file); return file; },
  };
  return f;
}

function makeFile(name, size) {
  const file = {
    getName: () => name, getSize: () => size,
    makeCopy(newName, dest) { const c = makeFile(newName, size); dest.files.push(c); copies.push(newName); return c; },
  };
  return file;
}
let copies = [];

function setup() {
  copies = [];
  const root = folder('RKS');
  const archive = root.add('Архив');
  const g = loadGas();
  g.rksRootFolder_ = () => root;
  return { g, root, archive };
}

const MANIFEST = {
  'ЕПД': { '2025-11-01': { 'ЕПД Мск_long (12).pdf': 1000 } },
  'Показания': { '2025-08-18': { 'a.jpg': 10, 'b.jpg': 20 } },
  'Счета': {},
};
const withManifest = (g, m) => vm.runInContext('var INBOX_MANIFEST = ' + JSON.stringify(m) + ';', g);
const find = (f, ...p) => p.reduce((x, nm) => x && x.folders.find(y => y.name === nm), f);

function fillArchive(archive, { aSize = 10 } = {}) {
  archive.add('ЕПД').add('2025-11-01').put('ЕПД Мск_long (12).pdf', 1000);
  const ph = archive.add('Показания').add('2025-08-18');
  ph.put('a.jpg', aSize);
  ph.put('b.jpg', 20);
}

test('copyArchiveToLive copies every archive file into the live dated folder under the same name', () => {
  const { g, root, archive } = setup();
  fillArchive(archive);
  withManifest(g, MANIFEST);
  const r = g.copyArchiveToLive();
  assert.equal(r.copied, 3);
  assert.equal(r.existing, 0);
  assert.deepEqual([...find(root, 'ЕПД', '2025-11-01').files.map(f => f.getName())], ['ЕПД Мск_long (12).pdf']);
  assert.deepEqual([...find(root, 'Показания', '2025-08-18').files.map(f => f.getName())], ['a.jpg', 'b.jpg']);
  assert.equal(find(archive, 'Показания', '2025-08-18').files.length, 2, 'the archive keeps its files');
  assert.equal(r.check.checked, 3);
  assert.equal(r.check.missing.length, 0);
  assert.equal(r.check.mismatched.length, 0);
});

test('copyArchiveToLive is idempotent: a second run copies nothing', () => {
  const { g, root, archive } = setup();
  fillArchive(archive);
  withManifest(g, MANIFEST);
  g.copyArchiveToLive();
  const again = g.copyArchiveToLive();
  assert.equal(again.copied, 0);
  assert.equal(again.existing, 3);
  assert.equal(find(root, 'Показания', '2025-08-18').files.length, 2);
});

test('a file already in the live folder is not overwritten', () => {
  const { g, root, archive } = setup();
  fillArchive(archive);
  root.add('Показания').add('2025-08-18').put('a.jpg', 10);
  withManifest(g, MANIFEST);
  const r = g.copyArchiveToLive();
  assert.equal(r.existing, 1);
  assert.equal(r.copied, 2);
});

test('the check against the local inbox reports a missing file and a different size', () => {
  const { g, archive } = setup();
  fillArchive(archive, { aSize: 11 }); // a.jpg is 11 bytes in Drive, 10 locally
  withManifest(g, { ...MANIFEST, 'Показания': { '2025-08-18': { 'a.jpg': 10, 'b.jpg': 20, 'c.jpg': 30 } } });
  const r = g.copyArchiveToLive();
  assert.deepEqual([...r.check.mismatched], ['Показания/2025-08-18/a.jpg']);
  assert.deepEqual([...r.check.missing], ['Показания/2025-08-18/c.jpg']);
  assert.equal(r.check.checked, 4);
});

test('without a manifest the files are copied but nothing is checked; without an archive nothing happens', () => {
  const { g, archive } = setup();
  fillArchive(archive);
  const r = g.copyArchiveToLive();
  assert.equal(r.copied, 3);
  assert.equal(r.check.checked, 0);
  const empty = setup();
  const none = empty.g.copyArchiveToLive();
  assert.equal(none.copied, 0);
});

test('inboxManifestSource lists dated folders and file sizes per Drive section', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inbox-'));
  try {
    fs.mkdirSync(path.join(dir, 'bills', '2025-11-01'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'bills', '2025-11-01', 'ЕПД Мск_long (12).pdf'), Buffer.alloc(1234));
    fs.mkdirSync(path.join(dir, 'bills', 'not-a-date'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'readings', '2025-08-18'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'readings', '2025-08-18', '1.jpg'), Buffer.alloc(5));
    fs.mkdirSync(path.join(dir, 'invoices'), { recursive: true });
    const { data, source } = inboxManifestSource(dir);
    assert.deepEqual(data, {
      'ЕПД': { '2025-11-01': { 'ЕПД Мск_long (12).pdf': 1234 } },
      'Показания': { '2025-08-18': { '1.jpg': 5 } },
      'Счета': {},
    });
    assert.ok(source.includes('var INBOX_MANIFEST = '));
    assert.deepEqual(datedFiles(path.join(dir, 'missing')), {});
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
