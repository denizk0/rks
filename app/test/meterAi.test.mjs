import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas, plain } from './gas-context.mjs';

const g = loadGas();
const ok4 = [
  { image_index: 0, meter: 'cold', value: 298.5, digits_text: '00298500', uncertain: false },
  { image_index: 1, meter: 'hot', value: 99.5, digits_text: '00099500', uncertain: false },
  { image_index: 2, meter: 'day', value: 5100, digits_text: '5100,00', uncertain: false },
  { image_index: 3, meter: 'night', value: 1980, digits_text: '1980,00', uncertain: false },
];

test('four recognized meters give readings and no issues', () => {
  const r = g.postprocessMeterResults(ok4, 4);
  assert.deepEqual(plain(r.readings), { cold: 298.5, hot: 99.5, day: 5100, night: 1980 });
  assert.deepEqual(plain(r.issues), []);
});

test('duplicate cold and missing hot are reported', () => {
  const res = [ok4[0], { ...ok4[1], meter: 'cold', value: 299 }, ok4[2], ok4[3]];
  const r = g.postprocessMeterResults(res, 4);
  assert.ok(r.issues.includes('Счётчик ХВС распознан на 2 фото'), r.issues.join('; '));
  assert.ok(r.issues.includes('Не найден счётчик: ГВС'), r.issues.join('; '));
  assert.equal(r.readings.hot, null);
});

test('unknown meter on a photo is reported with a 1-based photo number', () => {
  const res = [ok4[0], ok4[1], { ...ok4[2], meter: 'unknown', value: null, note: 'размыто' }, ok4[3]];
  const r = g.postprocessMeterResults(res, 4);
  assert.ok(r.issues.includes('Фото 3: счётчик не распознан'), r.issues.join('; '));
});

test('uncertain digits are reported with the model note', () => {
  const res = [{ ...ok4[0], uncertain: true, note: 'последний барабан между 2 и 3' }, ok4[1], ok4[2], ok4[3]];
  const r = g.postprocessMeterResults(res, 4);
  assert.ok(r.issues.includes('Фото 1: ХВС — неуверенно (последний барабан между 2 и 3)'), r.issues.join('; '));
  assert.equal(r.readings.cold, 298.5);
});

test('more than four photos is reported', () => {
  const r = g.postprocessMeterResults(ok4, 5);
  assert.ok(r.issues.includes('Фото больше четырёх'), r.issues.join('; '));
});

test('buildGeminiRequest puts the prompt first and one inline image per photo', () => {
  const req = g.buildGeminiRequest([{ mimeType: 'image/jpeg', data: 'AAA' }, { mimeType: 'image/png', data: 'BBB' }]);
  const parts = req.contents[0].parts;
  assert.equal(parts[0].text, g.meterPrompt());
  assert.deepEqual(plain(parts.slice(1)), [
    { inline_data: { mime_type: 'image/jpeg', data: 'AAA' } },
    { inline_data: { mime_type: 'image/png', data: 'BBB' } },
  ]);
  assert.equal(req.generationConfig.responseMimeType, 'application/json');
  assert.equal(req.generationConfig.responseSchema.type, 'ARRAY');
});

test('parseGeminiResponse reads the JSON text and skips thought parts', () => {
  const resp = { candidates: [{ content: { parts: [{ text: 'thinking…', thought: true }, { text: JSON.stringify(ok4) }] } }] };
  assert.deepEqual(plain(g.parseGeminiResponse(resp)), ok4);
});
