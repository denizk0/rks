// Meter readings: consumption, sanity checks, typical monthly use (pure).

var METER_KEYS = ['cold', 'hot', 'day', 'night'];

/** Consumption between two reading sets; water 3 decimals, electricity 2. */
function consumptionOf(prev, curr) {
  var cold = roundTo(curr.cold - prev.cold, 3);
  var hot = roundTo(curr.hot - prev.hot, 3);
  return {
    cold: cold,
    hot: hot,
    sewage: roundTo(cold + hot, 3),
    day: roundTo(curr.day - prev.day, 2),
    night: roundTo(curr.night - prev.night, 2),
  };
}

function isMissing_(v) {
  return v === null || v === undefined || v === '' || (typeof v === 'number' && isNaN(v));
}

function median_(xs) {
  if (!xs.length) return 0;
  var s = xs.slice().sort(function (a, b) { return a - b; });
  var mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** Median per-month consumption over consecutive reading sets (sorted by date). */
function typicalMonthly(readings) {
  var out = {};
  METER_KEYS.forEach(function (k) {
    var rates = [];
    for (var i = 1; i < readings.length; i++) {
      var months = Math.max(1, monthDiff(readings[i - 1].month, readings[i].month));
      rates.push((readings[i][k] - readings[i - 1][k]) / months);
    }
    out[k] = roundTo(median_(rates), METERS[k].decimals);
  });
  return out;
}

/** Errors block saving; warnings are shown for a second look. */
function validateReadings(prev, curr, typical) {
  var errors = [];
  var warnings = [];
  METER_KEYS.forEach(function (k) {
    if (isMissing_(curr[k])) errors.push('Не указано: ' + METERS[k].label);
  });
  if (!curr.date) errors.push('Не указана дата показаний');
  if (prev && curr.date && curr.date <= prev.date) {
    errors.push('Дата показаний не позже прошлых (' + formatDateRu(prev.date) + ')');
  }
  if (prev) {
    var months = Math.max(1, monthDiff(prev.month || monthOf(prev.date), curr.month || monthOf(curr.date || prev.date)));
    METER_KEYS.forEach(function (k) {
      if (isMissing_(curr[k])) return;
      var d = METERS[k].decimals;
      if (curr[k] < prev[k]) {
        errors.push(METERS[k].label + ': ' + formatQty(curr[k], d) + ' меньше прошлого ' + formatQty(prev[k], d));
        return;
      }
      var used = roundTo(curr[k] - prev[k], d);
      var usual = typical && typical[k];
      if (usual > 0 && used > 2 * usual * months) {
        warnings.push(METERS[k].label + ': расход ' + formatQty(used, d) + ' — больше обычного (≈' + formatQty(usual, d) + ' в месяц)');
      }
    });
  }
  return { errors: errors, warnings: warnings };
}
