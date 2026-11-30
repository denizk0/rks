// Project-wide constants. Top level holds only literals (Apps Script loads
// files in one global scope; Node tests load them into one vm context).

var SPREADSHEET_ID = '1oivzwdn4507f_MZOl5hgePhOukixSSe69yx-DgDmR5Y';

var TAB = {
  readings: 'Показания',
  bills: 'ЕПД',
  invoices: 'Счета',
  charges: 'Начисления',
  report: 'Отчёт',
};

var METERS = {
  cold: { serial: '21-103759', label: 'ХВС', article: 'ХВС', unit: 'м³', decimals: 3 },
  hot: { serial: '21-303691', label: 'ГВС', article: 'ГВС (носитель)', unit: 'м³', decimals: 3 },
  day: { serial: '20200583', label: 'Электричество день (T1)', article: 'Электричество день', unit: 'кВт·ч', decimals: 2 },
  night: { serial: '20200583', label: 'Электричество ночь (T2)', article: 'Электричество ночь', unit: 'кВт·ч', decimals: 2 },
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

// Web app deployment (kept stable with `clasp update-deployment`); ScriptApp.getService().getUrl()
// is unreliable for API-created deployments.
var WEBAPP_DEPLOYMENT_ID = 'AKfycbx9o-YQrJywOvMD-502R-EywoWe3XZEVeIXgzjXnnWBlLQFSyl2Kpc3NFMUnTldD1mt-g';
var WEBAPP_URL = 'https://script.google.com/macros/s/' + WEBAPP_DEPLOYMENT_ID + '/exec';
