// EPD (МосОблЕИРЦ) page text items -> structured bill (pure).
// Items come from pdf.js: {str, x, y, w}, y measured from the top (pt).

var BILL_NAME_MAX_X = 60;     // service names start at x≈29
var BILL_DATA_MIN_X = 160;    // volume/unit/tariff/money start at x≥167
var BILL_LINE_TOL = 3;        // items within 3pt of a line's y belong to it
var BILL_NAME_ATTACH = 6;     // name-only line attaches to a data line within 6pt

var BILL_COLUMN_WORDS = [
  ['Начислено', 'charged'],
  ['Перерасчеты', 'recalc'],
  ['Задолженность', 'debt'],
  ['Оплачено', 'paid'],
  ['ИТОГО', 'total'],
];

function billError_(code, message) {
  var e = new Error(message);
  e.code = code;
  return e;
}

function groupBillLines_(items) {
  var sorted = items.slice().sort(function (a, b) { return a.y - b.y || a.x - b.x; });
  var lines = [];
  sorted.forEach(function (it) {
    var last = lines[lines.length - 1];
    if (last && Math.abs(it.y - last.y) < BILL_LINE_TOL) last.items.push(it);
    else lines.push({ y: it.y, items: [it] });
  });
  lines.forEach(function (l) {
    l.items.sort(function (a, b) { return a.x - b.x; });
    l.text = l.items.map(function (i) { return i.str.trim(); }).join(' ');
  });
  return lines;
}

function isNum_(s) {
  return !isNaN(parseRuNumber(s));
}

function numbersOf_(items) {
  return items.filter(function (i) { return isNum_(i.str); }).map(function (i) { return parseRuNumber(i.str); });
}

function findLineIndex_(lines, prefix, from) {
  for (var i = from || 0; i < lines.length; i++) {
    if (lines[i].text.indexOf(prefix) === 0) return i;
  }
  return -1;
}

function billMonth_(lines) {
  var re = /УСЛУГИ ЗА ([А-ЯЁа-яё]+) (\d{4})/;
  var titleIdx = -1;
  var month = null;
  for (var i = 0; i < lines.length; i++) {
    var m = re.exec(lines[i].text);
    if (!m) continue;
    var idx = RU_MONTHS.indexOf(m[1].toLowerCase());
    if (idx < 0) continue;
    month = m[2] + '-' + (idx < 9 ? '0' : '') + (idx + 1);
    if (lines[i].text.indexOf('РАСЧЕТ РАЗМЕРА') === 0 || titleIdx < 0) titleIdx = i;
  }
  if (!month) throw billError_('no-month', 'В ЕПД не найден заголовок «… УСЛУГИ ЗА <месяц> <год>»');
  return { month: month, titleIdx: titleIdx };
}

function billColumns_(lines, titleIdx) {
  var titleY = lines[titleIdx].y;
  var found = [];
  lines.forEach(function (l) {
    if (l.y <= titleY || l.y > titleY + 30) return;
    l.items.forEach(function (it) {
      BILL_COLUMN_WORDS.forEach(function (w) {
        if (it.str.trim().indexOf(w[0]) === 0 && !found.some(function (f) { return f.key === w[1]; })) {
          found.push({ key: w[1], x: it.x });
        }
      });
    });
  });
  var keys = found.sort(function (a, b) { return a.x - b.x; }).map(function (f) { return f.key; });
  if (keys.indexOf('charged') < 0 || keys.indexOf('total') < 0) {
    throw billError_('no-header', 'В ЕПД не найдены колонки «Начислено» и «ИТОГО»');
  }
  return { columns: keys };
}

function sectionOf_(text) {
  if (/жилищн/i.test(text)) return 'жилищные';
  if (/коммунальн/i.test(text)) return 'коммунальные';
  if (/иные/i.test(text)) return 'иные';
  return '';
}

function parseBill(items) {
  var lines = groupBillLines_(items);
  var head = billMonth_(lines);
  var cols = billColumns_(lines, head.titleIdx);
  // The charges table runs from the first section header to the payment note.
  var startIdx = findLineIndex_(lines, 'Начисления за', head.titleIdx);
  if (startIdx < 0) throw billError_('no-lines', 'В ЕПД не найдена таблица начислений');
  var endIdx = findLineIndex_(lines, 'Оплата, не учтенная', startIdx);
  if (endIdx < 0) endIdx = lines.length;

  var bill = {
    month: head.month, columns: cols.columns, lines: [], recalcDetails: [], penalty: [],
    peni: { charged: 0, debtStart: 0 }, totals: {}, meters: [], checks: [],
  };

  // Pass 1: classify lines in the charges table.
  var dataRows = [];
  var nameLines = [];
  var section = '';
  for (var i = startIdx; i < endIdx; i++) {
    var l = lines[i];
    var t = l.text;
    if (t.indexOf('Начисления за') === 0) { section = sectionOf_(t); continue; }
    if (t.indexOf('Всего за') === 0) {
      if (t.indexOf('без учета') >= 0) {
        var tot = numbersOf_(l.items.filter(function (it) { return it.x >= BILL_DATA_MIN_X; }));
        cols.columns.forEach(function (k, j) { bill.totals[k] = tot[j]; });
      }
      continue;
    }
    if (t.indexOf('Итого к оплате') === 0) continue;
    if (t.indexOf('Начислено пени') === 0 || t.indexOf('Сумма задолженности по пени') === 0) continue;
    var dataItems = l.items.filter(function (it) { return it.x >= BILL_DATA_MIN_X; });
    var names = l.items.filter(function (it) { return it.x < BILL_NAME_MAX_X && !isNum_(it.str); });
    if (numbersOf_(dataItems).length >= 3) dataRows.push({ y: l.y, text: t, names: names, data: dataItems, section: section, extra: [] });
    else if (names.length) nameLines.push({ y: l.y, names: names });
  }

  // Pass 2: attach wrapped name lines to the nearest data row.
  nameLines.forEach(function (nl) {
    var best = null;
    dataRows.forEach(function (r) {
      var d = Math.abs(r.y - nl.y);
      if (d <= BILL_NAME_ATTACH && (!best || d < best.d || (d === best.d && r.y > best.r.y))) best = { r: r, d: d };
    });
    if (!best) throw billError_('orphan-name', 'В ЕПД строка без чисел: ' + nl.names.map(function (n) { return n.str; }).join(' '));
    best.r.extra.push(nl);
  });

  // Pass 3: build service lines.
  dataRows.forEach(function (r) {
    var parts = r.extra.concat([{ y: r.y, names: r.names }]).sort(function (a, b) { return a.y - b.y; });
    var service = normalizeServiceName(parts.map(function (p) {
      return p.names.map(function (n) { return n.str; }).join(' ');
    }).join(' '));
    var nums = [];
    var unit = '';
    r.data.forEach(function (it) {
      if (isNum_(it.str)) nums.push(parseRuNumber(it.str));
      else if (!unit && nums.length === 1) unit = it.str.trim();
    });
    if (nums.length !== 2 + cols.columns.length) {
      throw billError_('bad-row', 'В ЕПД строка с неожиданным числом значений (' + nums.length + '): ' + service + ' ' + r.text);
    }
    var cls = classifyService(service);
    var line = {
      section: cls.category === 'insurance' ? 'страхование' : r.section,
      service: service, article: cls.article, category: cls.category,
      volume: nums[0], unit: unit, tariff: nums[1],
      charged: 0, recalc: 0, debt: 0, paid: 0, total: 0,
    };
    cols.columns.forEach(function (k, j) { line[k] = nums[2 + j]; });
    bill.lines.push(line);
  });
  if (!bill.lines.length) throw billError_('no-lines', 'В ЕПД не найдено ни одной строки услуг');

  parseBillExtras_(lines, bill);
  bill.checks = billChecks_(bill);
  return bill;
}

function parseBillExtras_(lines, bill) {
  lines.forEach(function (l) {
    var nums = numbersOf_(l.items);
    if (l.text.indexOf('Начислено пени') === 0 && nums.length) bill.peni.charged = nums[nums.length - 1];
    if (l.text.indexOf('Сумма задолженности по пени') === 0 && nums.length) bill.peni.debtStart = nums[nums.length - 1];
  });

  var recIdx = findLineIndex_(lines, 'Сведения о перерасчетах');
  if (recIdx >= 0) {
    for (var i = recIdx + 1; i < lines.length; i++) {
      var t = lines[i].text;
      if (t.indexOf('Справочная информация') === 0 || t.indexOf('Сведения о') === 0) break;
      var its = lines[i].items;
      var last = its[its.length - 1];
      if (its.length < 2 || !isNum_(last.str)) continue;
      bill.recalcDetails.push({
        service: normalizeServiceName(its[0].str),
        reason: its.slice(1, -1).map(function (x) { return x.str.trim(); }).join(' '),
        amount: parseRuNumber(last.str),
      });
    }
  }

  var penIdx = findLineIndex_(lines, 'Сведения о применении повышающих');
  if (penIdx >= 0) {
    for (var k = penIdx + 1; k < lines.length; k++) {
      var tx = lines[k].text;
      if (tx.indexOf('Сведения о') === 0 || tx.indexOf('Справочная') === 0 || tx.indexOf('ЕДИНЫЙ') === 0) break;
      var pn = numbersOf_(lines[k].items);
      if (pn.length < 2) continue;
      bill.penalty.push({ service: normalizeServiceName(lines[k].items[0].str), coefficient: pn[0], amount: pn[pn.length - 1] });
    }
  }

  var refIdx = findLineIndex_(lines, 'Справочная информация');
  if (refIdx >= 0) {
    for (var m = refIdx + 1; m < lines.length; m++) {
      var mi = lines[m].items;
      if (!mi.some(function (x) { return x.str.trim() === 'ИПУ'; })) continue;
      var mn = numbersOf_(mi);
      if (mn.length < 4) continue;
      bill.meters.push({ service: normalizeServiceName(mi[0].str), number: String(mn[0]), prev: mn[1], curr: mn[2], volume: mn[3] });
    }
  }
}

function billChecks_(bill) {
  var checks = [];
  var payable = bill.lines.filter(function (l) { return l.category !== 'insurance'; });
  var sum = function (key) { return round2(payable.reduce(function (s, l) { return s + (l[key] || 0); }, 0)); };

  var sc = sum('charged');
  checks.push({ code: 'sum-charged', level: 'error', ok: Math.abs(sc - (bill.totals.charged || 0)) <= 0.02,
    message: 'Сумма «Начислено» ' + formatMoney(sc) + ' против итога ' + formatMoney(bill.totals.charged || 0) });
  if (bill.columns.indexOf('recalc') >= 0) {
    var sr = sum('recalc');
    checks.push({ code: 'sum-recalc', level: 'error', ok: Math.abs(sr - (bill.totals.recalc || 0)) <= 0.02,
      message: 'Сумма перерасчётов ' + formatMoney(sr) + ' против итога ' + formatMoney(bill.totals.recalc || 0) });
  }
  var needed = ['ХВС', 'ГВС (носитель)', 'Водоотведение', 'Электричество день', 'Электричество ночь'];
  var missing = needed.filter(function (a) {
    return !bill.lines.some(function (l) { return l.article === a && l.tariff > 0; });
  });
  checks.push({ code: 'tariffs', level: 'error', ok: missing.length === 0,
    message: missing.length ? 'Нет тарифа: ' + missing.join(', ') : 'Тарифы найдены' });
  bill.lines.forEach(function (l) {
    if (l.category === 'tenant-meter' && Math.abs(l.volume * l.tariff - l.charged) > 0.05) {
      checks.push({ code: 'vol-x-tariff', level: 'warning', ok: false,
        message: l.service + ': объём × тариф ≠ начислено (' + l.volume + ' × ' + l.tariff + ' ≠ ' + formatMoney(l.charged) + ')' });
    }
    if (l.category === 'other') {
      checks.push({ code: 'unknown-service', level: 'warning', ok: false, message: 'Незнакомая услуга: ' + l.service });
    }
  });
  return checks;
}
