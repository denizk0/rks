// Meter photo reading with Gemini: prompt, response schema, request and post-processing (pure).

/** The model prompt; meter serials come from .env via env(). */
function meterPrompt() {
  return [
    'You read utility meter photos for one apartment. There are exactly four meters:',
    '- "cold": cold-water meter ITELMA, serial ' + env('COLD_METER_SERIAL') + ', BLUE stripe on the dial.',
    '- "hot": hot-water meter ITELMA, serial ' + env('HOT_METER_SERIAL') + ', RED stripe on the dial.',
    '- "day": electricity meter Mercury 200 (LCD), tariff indicator "T1" at the left of the display.',
    '- "night": the same electricity meter showing tariff indicator "T2".',
    'Water meters have 8 drums: 5 black (cubic metres) then 3 red (litres). value = black digits + "." + red digits, e.g. drums 00289303 -> 289.303. If a drum is between two digits take the LOWER digit (between 9 and 0 take 9).',
    'The electricity LCD shows kWh with two decimals, e.g. "4983,49" -> 4983.49.',
    'For every image (0-based index in the given order) return one object: image_index, meter (cold|hot|day|night|unknown), value (number or null if unreadable), digits_text (the digits exactly as seen), uncertain (true if any digit is ambiguous), note (short reason when uncertain or unknown).',
  ].join('\n');
}

var METER_SCHEMA = {
  type: 'ARRAY',
  items: {
    type: 'OBJECT',
    properties: {
      image_index: { type: 'INTEGER' },
      meter: { type: 'STRING', enum: ['cold', 'hot', 'day', 'night', 'unknown'] },
      value: { type: 'NUMBER', nullable: true },
      digits_text: { type: 'STRING' },
      uncertain: { type: 'BOOLEAN' },
      note: { type: 'STRING' },
    },
    required: ['image_index', 'meter', 'value', 'digits_text', 'uncertain'],
  },
};

var GEMINI_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models/';

/** images: [{mimeType, data(base64)}] -> generateContent request body. */
function buildGeminiRequest(images) {
  var parts = [{ text: meterPrompt() }];
  images.forEach(function (img) { parts.push({ inline_data: { mime_type: img.mimeType, data: img.data } }); });
  return {
    contents: [{ role: 'user', parts: parts }],
    generationConfig: { responseMimeType: 'application/json', responseSchema: METER_SCHEMA },
  };
}

/** generateContent response JSON -> array of per-image results. */
function parseGeminiResponse(resp) {
  var cand = resp && resp.candidates && resp.candidates[0];
  var parts = (cand && cand.content && cand.content.parts) || [];
  var text = parts.filter(function (p) { return p.text && !p.thought; }).map(function (p) { return p.text; }).join('');
  if (!text) throw new Error('Gemini не вернул результат' + (cand && cand.finishReason ? ' (' + cand.finishReason + ')' : ''));
  return JSON.parse(text);
}

/** Map model results to the four readings and list every problem the owner must see. */
function postprocessMeterResults(results, imageCount) {
  var issues = [];
  var found = { cold: [], hot: [], day: [], night: [] };
  var byImage = [];
  if (imageCount > 4) issues.push('Фото больше четырёх');
  (results || []).slice().sort(function (a, b) { return a.image_index - b.image_index; }).forEach(function (r) {
    var n = r.image_index + 1;
    byImage.push({ imageIndex: r.image_index, meter: r.meter, value: r.value, uncertain: !!r.uncertain, note: r.note || '' });
    if (!found[r.meter] || r.value === null || r.value === undefined) {
      issues.push('Фото ' + n + ': счётчик не распознан');
      return;
    }
    found[r.meter].push(r);
    if (r.uncertain) issues.push('Фото ' + n + ': ' + METERS[r.meter].label + ' — неуверенно (' + (r.note || 'проверьте цифры') + ')');
  });
  var readings = {};
  ['cold', 'hot', 'day', 'night'].forEach(function (k) {
    if (!found[k].length) {
      issues.push('Не найден счётчик: ' + METERS[k].label);
      readings[k] = null;
      return;
    }
    if (found[k].length > 1) issues.push('Счётчик ' + METERS[k].label + ' распознан на ' + found[k].length + ' фото');
    readings[k] = Number(found[k][0].value);
  });
  return { readings: readings, byImage: byImage, issues: issues };
}
