// The wizard page (Wizard.html + WizardClient.html) runs only in the browser; check what can be checked here:
// the script parses, every element it looks up exists, the three steps each explain what to do,
// and past invoices and settings start collapsed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const GAS = path.resolve(import.meta.dirname, '../gas');
const read = name => fs.readFileSync(path.join(GAS, name), 'utf8');
const page = read('Wizard.html');
const client = read('WizardClient.html');
const script = (/<script type="module">([\s\S]*)<\/script>/.exec(client) || [])[1];
const ids = new Set([...page.matchAll(/\bid="([\w-]+)"/g)].map(m => m[1]));

test('WizardClient.html module script is valid JavaScript', () => {
  assert.ok(script, 'module script found');
  const file = path.join(os.tmpdir(), `rks-wizard-client-${process.pid}.mjs`);
  fs.writeFileSync(file, script);
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
  } finally {
    fs.unlinkSync(file);
  }
});

test('every element the script looks up exists in Wizard.html', () => {
  const literal = [...script.matchAll(/\$\('([\w-]+)'\)/g)].map(m => m[1]);
  assert.ok(literal.length > 20, 'the script looks up the page elements by id');
  for (const id of literal) assert.ok(ids.has(id), `#${id} is missing in Wizard.html`);
  // Per-meter fields are looked up as $('r-' + k) / $('p-' + k).
  for (const prefix of [...script.matchAll(/\$\('([\w-]+-)' \+ k\)/g)].map(m => m[1])) {
    for (const k of ['cold', 'hot', 'day', 'night']) assert.ok(ids.has(prefix + k), `#${prefix}${k} is missing`);
  }
});

test('Wizard.html pulls in its own styles and script, not the old page files', () => {
  assert.ok(page.includes("include('WizardStyles')"));
  assert.ok(page.includes("include('WizardClient')"));
  assert.ok(!page.includes("include('Client')"));
});

test('three steps, each with a «what to do» explanation', () => {
  for (const n of [1, 2, 3]) {
    const m = new RegExp(`<section[^>]*id="step-${n}"[\\s\\S]*?</section>`).exec(page);
    assert.ok(m, `step ${n} section`);
    assert.ok(m[0].includes('class="howto"'), `step ${n} explains what to do`);
  }
});

test('past invoices, old bills and settings start collapsed', () => {
  for (const id of ['past', 'old', 'settings']) {
    const tag = new RegExp(`<details[^>]*id="${id}"[^>]*>`).exec(page);
    assert.ok(tag, `#${id} is a <details>`);
    assert.ok(!/\sopen\b/.test(tag[0]), `#${id} is closed`);
  }
});

test('pdf.js is the same pinned version as the old page and the Node tests', () => {
  assert.ok(script.includes('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs'));
});

test('step-state classes of the stepper are styled only inside .stepper', () => {
  // A global rule for the same class name (e.g. the «done» box after saving) would also frame the step tab.
  const m = /\$\('tab-' \+ i\)\.className = i === n \? '(\w+)' : \(i < n \? '(\w+)'/.exec(script);
  assert.ok(m, 'showStep sets the tab class');
  const css = read('WizardStyles.html');
  for (const cls of [m[1], m[2]]) {
    const selectors = [...css.matchAll(/([^{}]+)\{/g)].flatMap(r => r[1].split(','))
      .map(s => s.trim()).filter(s => s.split(/[\s>+~]+/).some(part => part.split('.').slice(1).some(c => c.split(/[:#[]/)[0] === cls)));
    for (const s of selectors) assert.ok(s.startsWith('.stepper'), `«${s}» styles .${cls} outside the stepper`);
  }
});
