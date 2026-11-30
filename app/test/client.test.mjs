import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

// The page script is only executed in the browser; at least make sure it parses.
test('Client.html module script is valid JavaScript', () => {
  const html = fs.readFileSync(path.resolve(import.meta.dirname, '../gas/Client.html'), 'utf8');
  const m = /<script type="module">([\s\S]*)<\/script>/.exec(html);
  assert.ok(m, 'module script found');
  const file = path.join(os.tmpdir(), `rks-client-${process.pid}.mjs`);
  fs.writeFileSync(file, m[1]);
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
  } finally {
    fs.unlinkSync(file);
  }
});
