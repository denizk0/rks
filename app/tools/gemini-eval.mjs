// Measures meter-reading accuracy of Gemini models on the 15 labeled photo sets.
// Usage: node tools/gemini-eval.mjs [model ...]   (key from ../.env, never printed)
import fs from 'node:fs';
import path from 'node:path';
import { loadGas } from '../test/gas-context.mjs';

const APP = path.resolve(import.meta.dirname, '..');
const READINGS_DIR = path.resolve(APP, '../inbox/readings');
const DEFAULT_MODELS = ['gemini-3.5-flash', 'gemini-3.1-flash-lite', 'gemini-flash-latest', 'gemini-3.1-flash-lite-preview'];
const PAUSE_MS = 4000;

export function readEnv(file) {
  const out = {};
  for (const raw of fs.readFileSync(file, 'utf8').replace(/^﻿/, '').split('\n')) {
    const line = raw.replace(/\r$/, '').trim();
    if (!line || line.startsWith('#')) continue;
    const i = line.indexOf('=');
    if (i > 0) out[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^"(.*)"$/, '$1');
  }
  return out;
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function main() {
  const env = readEnv(path.resolve(APP, '../.env'));
  const key = env.GEMINI_API_KEY;
  if (!key) throw new Error('GEMINI_API_KEY not found in .env');
  // The prompt must carry the real meter serials, exactly as in production.
  const g = loadGas({ COLD_METER_SERIAL: env.COLD_METER_SERIAL, HOT_METER_SERIAL: env.HOT_METER_SERIAL });
  const sets = JSON.parse(fs.readFileSync(path.join(APP, 'test/fixtures/photo-labels.json'), 'utf8'));
  const models = process.argv.slice(2).length ? process.argv.slice(2) : DEFAULT_MODELS;

  for (const model of models) {
    let right = 0;
    let total = 0;
    const errors = [];
    const started = Date.now();
    for (const set of sets) {
      const names = Object.keys(set.files);
      const images = names.map(n => ({ mimeType: 'image/jpeg', data: fs.readFileSync(path.join(READINGS_DIR, n)).toString('base64') }));
      total += names.length;
      let results = [];
      try {
        const resp = await fetch(`${g.GEMINI_ENDPOINT}${encodeURIComponent(model)}:generateContent`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
          body: JSON.stringify(g.buildGeminiRequest(images)),
        });
        const body = await resp.json();
        if (!resp.ok) throw new Error(`HTTP ${resp.status}: ${(body.error && body.error.message || '').split(key).join('***')}`);
        results = g.parseGeminiResponse(body);
      } catch (e) {
        errors.push(`${set.set}: ${e.message}`);
      }
      names.forEach((n, i) => {
        const [meter, value, tolOverride] = set.files[n];
        const r = results.find(x => x.image_index === i);
        const tol = tolOverride ?? (meter === 'cold' || meter === 'hot' ? 0.005 : 0.011);
        if (r && r.meter === meter && r.value !== null && Math.abs(r.value - value) <= tol) right++;
        else if (results.length) errors.push(`${set.set} ${n}: got ${r ? `${r.meter} ${r.value}` : 'nothing'}, want ${meter} ${value}`);
      });
      await sleep(PAUSE_MS);
    }
    const secs = Math.round((Date.now() - started) / 1000);
    console.log(`${model}: верно ${right}/${total} (${secs} с)${errors.length ? ', ошибки:\n  ' + errors.join('\n  ') : ''}`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(APP, 'tools/gemini-eval.mjs')) {
  main().catch(e => { console.error(e.message); process.exit(1); });
}
