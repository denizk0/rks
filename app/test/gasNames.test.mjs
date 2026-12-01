// Apps Script keys project files by name without the extension: `Foo.js` and `Foo.html` cannot both exist,
// and `clasp push` fails with «A file with this name already exists in the current project: Foo».
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

test('every gas/ file has a name of its own, extension aside', () => {
  const files = fs.readdirSync(path.resolve(import.meta.dirname, '../gas')).filter(f => /\.(js|gs|html|json)$/.test(f));
  const seen = new Map();
  for (const f of files) {
    const base = f.replace(/\.\w+$/, '');
    assert.ok(!seen.has(base), `${f} and ${seen.get(base)} share the name «${base}» in Apps Script`);
    seen.set(base, f);
  }
});
