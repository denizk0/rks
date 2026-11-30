// Settings in Script Properties (Apps Script only). A one-time gas/Secrets.js
// (generated from .env, never in git) seeds them and is removed afterwards.

function getSetting(name) {
  var props = PropertiesService.getScriptProperties();
  var value = props.getProperty(name);
  if (value) return value;
  if (typeof BOOTSTRAP_SECRETS !== 'undefined' && BOOTSTRAP_SECRETS && BOOTSTRAP_SECRETS[name]) {
    props.setProperty(name, BOOTSTRAP_SECRETS[name]);
    return BOOTSTRAP_SECRETS[name];
  }
  return null;
}

/** Empty key/model never overwrite saved values; the footer may be cleared on purpose. */
function setSettings(s) {
  var props = PropertiesService.getScriptProperties();
  if (s.apiKey && String(s.apiKey).trim()) props.setProperty('GEMINI_API_KEY', String(s.apiKey).trim());
  if (s.model && String(s.model).trim()) props.setProperty('MODEL_NAME', String(s.model).trim());
  if (s.footer !== undefined && s.footer !== null) props.setProperty('INVOICE_FOOTER', String(s.footer));
}

function hasApiKey() {
  return !!getSetting('GEMINI_API_KEY');
}
