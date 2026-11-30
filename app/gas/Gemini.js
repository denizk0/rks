// Gemini adapter (Apps Script only): UrlFetchApp -> generateContent.

function geminiReadMeters(images) {
  var key = getSetting('GEMINI_API_KEY');
  if (!key) throw new Error('Нет ключа Gemini — откройте «Настройки»');
  var model = getSetting('MODEL_NAME') || DEFAULT_MODEL;
  var resp = UrlFetchApp.fetch(GEMINI_ENDPOINT + encodeURIComponent(model) + ':generateContent', {
    method: 'post',
    contentType: 'application/json',
    headers: { 'x-goog-api-key': key },
    payload: JSON.stringify(buildGeminiRequest(images)),
    muteHttpExceptions: true,
  });
  var code = resp.getResponseCode();
  var body = resp.getContentText();
  if (code !== 200) {
    var message = '';
    try { message = JSON.parse(body).error.message; } catch (e) { message = body.slice(0, 200); }
    throw new Error('Gemini HTTP ' + code + ': ' + String(message).split(key).join('***'));
  }
  return parseGeminiResponse(JSON.parse(body));
}
