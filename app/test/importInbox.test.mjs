// Check of the live Drive folders against the local inbox, and the inbox manifest tool.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadGas } from './gas-context.mjs';
import { inboxManifestSource, datedFiles, meterLabels } from '../tools/make-inbox-manifest.mjs';

function folder(name) {
  return {
    name, folders: [], files: [],
    getName() { return this.name; },
    getFoldersByName(nm) { const hit = this.folders.filter(x => x.name === nm); let i = 0; return { hasNext: () => i < hit.length, next: () => hit[i++] }; },
    getFilesByName(nm) { const hit = this.files.filter(x => x.getName() === nm); let i = 0; return { hasNext: () => i < hit.length, next: () => hit[i++] }; },
    add(nm) { const c = folder(nm); this.folders.push(c); return c; },
    put(nm, size) { this.files.push({ getName: () => nm, getSize: () => size }); return this; },
  };
}

const MANIFEST = {
  'ЕПД': { '2025-11-01': { 'ЕПД Мск_long (12).pdf': 1000 } },
  'Показания': { '2025-08-18': { 'a.jpg': 10, 'b.jpg': 20 } },
  'Счета': {},
};

function setup(manifest = MANIFEST) {
  const root = folder('RKS');
  const g = loadGas();
  g.rksRootFolder_ = () => root;
  if (manifest) vm.runInContext('var INBOX_MANIFEST = ' + JSON.stringify(manifest) + ';', g);
  return { g, root };
}

function fillLive(root, { aSize = 10, withB = true } = {}) {
  root.add('ЕПД').add('2025-11-01').put('ЕПД Мск_long (12).pdf', 1000);
  const ph = root.add('Показания').add('2025-08-18').put('a.jpg', aSize);
  if (withB) ph.put('b.jpg', 20);
}

test('verifyInbox: every local file is in the live folder with the same name and size', () => {
  const { g, root } = setup();
  fillLive(root);
  const r = g.verifyInbox();
  assert.equal(r.checked, 3);
  assert.equal(r.missing.length, 0);
  assert.equal(r.mismatched.length, 0);
});

test('verifyInbox reports a missing file, a missing folder and a different size', () => {
  const { g, root } = setup({ ...MANIFEST, 'Показания': { '2025-08-18': { 'a.jpg': 10, 'b.jpg': 20, 'c.jpg': 30 }, '2025-09-18': { 'd.jpg': 5 } } });
  fillLive(root, { aSize: 11 }); // a.jpg is 11 bytes in Drive, 10 locally
  const r = g.verifyInbox();
  assert.deepEqual([...r.mismatched], ['Показания/2025-08-18/a.jpg']);
  assert.deepEqual([...r.missing], ['Показания/2025-08-18/c.jpg', 'Показания/2025-09-18/d.jpg']);
  assert.equal(r.checked, 5);
});

test('verifyInbox with an empty Drive lists everything as missing; without a manifest it checks nothing', () => {
  const empty = setup();
  assert.equal(empty.g.verifyInbox().missing.length, 3);
  const none = setup(null);
  assert.equal(none.g.verifyInbox().checked, 0);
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

test('meterLabels maps the labelled photo sets to meter names, only for photos that are in the inbox', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'labels-'));
  try {
    const labels = path.join(dir, 'labels.json');
    fs.writeFileSync(labels, JSON.stringify([{ set: '2026-11-20', files: {
      '2026-11-20/a.jpg': ['cold', 1], '2026-11-20/b.jpg': ['hot', 2], '2026-11-20/c.jpg': ['day', 3], '2026-11-20/d.jpg': ['night', 4],
      '2026-11-20/not-in-inbox.jpg': ['cold', 5], '2026-10-19/a.jpg': ['cold', 6], '2026-11-20/e.jpg': ['gas', 7] } }]));
    const data = { 'Показания': { '2026-11-20': { 'a.jpg': 1, 'b.jpg': 1, 'c.jpg': 1, 'd.jpg': 1, 'e.jpg': 1 } } };
    assert.deepEqual(meterLabels(data, labels), {
      'Показания/2026-11-20/a.jpg': 'ХВС', 'Показания/2026-11-20/b.jpg': 'ГВС',
      'Показания/2026-11-20/c.jpg': 'Электричество день', 'Показания/2026-11-20/d.jpg': 'Электричество ночь',
    });
    assert.deepEqual(meterLabels(data, path.join(dir, 'missing.json')), {});
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
