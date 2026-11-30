// Numbers, money, months and Russian formatting helpers (pure).

var RU_MONTHS = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь',
  'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];

var NBSP = ' ';

/** Round half away from zero to `d` decimals, tolerant to binary noise. */
function roundTo(x, d) {
  var f = Math.pow(10, d);
  var sign = x < 0 ? -1 : 1;
  return sign * Math.round(Math.abs(x) * f + 1e-7) / f;
}

function round2(x) {
  return roundTo(x, 2);
}

/** "1 962,40" | "0.082716" | "-0,96" | "289,303" -> number; anything else -> NaN. */
function parseRuNumber(s) {
  if (typeof s === 'number') return s;
  if (s === null || s === undefined) return NaN;
  var t = String(s).replace(/[\s  ]/g, '').replace(/[−–]/g, '-').replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(t)) return NaN;
  return Number(t);
}

function groupThousands_(intPart) {
  return intPart.replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
}

/** 5239.82 -> "5 239,82" (NBSP thousands, decimal comma). */
function formatMoney(x) {
  var v = round2(x);
  var neg = v < 0;
  var parts = Math.abs(v).toFixed(2).split('.');
  return (neg ? '-' : '') + groupThousands_(parts[0]) + ',' + parts[1];
}

/** 9.197, 3 -> "9,197". */
function formatQty(x, d) {
  var v = roundTo(x, d);
  var neg = v < 0;
  var parts = Math.abs(v).toFixed(d).split('.');
  return (neg ? '-' : '') + groupThousands_(parts[0]) + (d > 0 ? ',' + parts[1] : '');
}

/** "2026-11-20" -> "20.11.2026". */
function formatDateRu(iso) {
  var p = String(iso).split('-');
  return p[2] + '.' + p[1] + '.' + p[0];
}

/** "2026-12-20" -> "2026-12". */
function monthOf(iso) {
  return String(iso).slice(0, 7);
}

/** "2026-11", 2 -> "2027-01". */
function addMonths(month, n) {
  var y = Number(month.slice(0, 4));
  var m = Number(month.slice(5, 7)) - 1 + n;
  y += Math.floor(m / 12);
  m = ((m % 12) + 12) % 12;
  return y + '-' + (m < 9 ? '0' : '') + (m + 1);
}

/** Whole months from a to b ("2026-08", "2026-11" -> 3). */
function monthDiff(a, b) {
  return (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7));
}

/** "2026-11" -> "ноябрь 2026". */
function monthNameRu(month) {
  return RU_MONTHS[Number(month.slice(5, 7)) - 1] + ' ' + month.slice(0, 4);
}
