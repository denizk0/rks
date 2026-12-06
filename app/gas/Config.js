// Project-wide constants. Top level holds only literals (Apps Script loads
// files in one global scope; Node tests load them into one vm context).

// Deployment-specific values (sheet ID, web app deployment, meter serials) live in ../../.env.
// tools/make-env.mjs turns them into gas/Env.js (`var ENV = {...}`, not in git). Read them
// through env() at call time: Apps Script loads Config.js before Env.js.
function env(name) {
  var v = typeof ENV !== 'undefined' && ENV ? ENV[name] : '';
  if (!v) throw new Error('Нет ' + name + ' в gas/Env.js — заполните .env и выполните npm run env');
  return v;
}

function webAppUrl() {
  return 'https://script.google.com/macros/s/' + env('WEBAPP_DEPLOYMENT_ID') + '/exec';
}

/** Link to the wizard on its own (beta) deployment, or null while WIZARD_DEPLOYMENT_ID is not set. Never throws. */
function wizardUrl() {
  var id = typeof ENV !== 'undefined' && ENV ? ENV.WIZARD_DEPLOYMENT_ID : '';
  return id ? 'https://script.google.com/macros/s/' + id + '/exec?ui=wizard' : null;
}

var TAB = {
  readings: 'Показания',
  bills: 'ЕПД',
  invoices: 'Счета',
  charges: 'Начисления',
  report: 'Отчёт',
};

// Water meter serials (used in the Gemini prompt): env('COLD_METER_SERIAL'), env('HOT_METER_SERIAL').
var METERS = {
  // `short` is the plain name of the meter: the description of its photo in Drive and the «Файлы» category.
  cold: { label: 'ХВС', short: 'ХВС', article: 'ХВС', unit: 'м³', decimals: 3 },
  hot: { label: 'ГВС', short: 'ГВС', article: 'ГВС (носитель)', unit: 'м³', decimals: 3 },
  day: { label: 'Электричество день (T1)', short: 'Электричество день', article: 'Электричество день', unit: 'кВт·ч', decimals: 2 },
  night: { label: 'Электричество ночь (T2)', short: 'Электричество ночь', article: 'Электричество ночь', unit: 'кВт·ч', decimals: 2 },
};

// Bills older than this month are reference-only and never enter a new invoice.
var FIRST_BILLABLE_MONTH = '2026-11';

// Recalculation lines of these categories are charged to the tenant by default.
var RECALC_DEFAULT_CATEGORIES = ['tenant-bill', 'odn'];

var CATEGORY_LABEL = {
  'tenant-meter': 'арендатор-счётчик',
  'tenant-bill': 'арендатор-из-ЕПД',
  'odn': 'ОДН',
  'owner': 'собственник',
  'insurance': 'страхование',
  'other': 'прочее',
  'penalty': 'штраф',
  'peni': 'пени',
};

var DEFAULT_MODEL = 'gemini-3.5-flash';

// The web app URL comes from env('WEBAPP_DEPLOYMENT_ID') (kept stable with `clasp update-deployment`);
// ScriptApp.getService().getUrl() is unreliable for API-created deployments.
