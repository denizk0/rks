// Owner's report: article groups and the reference monthly summary (pure).
// Report.js writes SUMIFS formulas with the same semantics; reportSelfCheck compares both.

var REPORT_GROUPS = [
  { title: 'Электричество', articles: ['Электричество день', 'Электричество ночь'] },
  { title: 'Вода', articles: ['ХВС', 'ГВС (носитель)', 'Водоотведение'] },
  { title: 'ГВС (энергия)', articles: ['ГВС (энергия)'] },
  { title: 'Отопление', articles: ['Отопление'] },
  { title: 'ОДН', articles: ['ОДН'] },
  { title: 'Перерасчёты', articles: ['Перерасчёты'] },
  { title: 'Штраф за поверку', articles: ['Штраф за поверку'] },
  { title: 'Жилищные и прочие', articles: ['Капремонт', 'Содержание', 'ТКО', 'ВДГО', 'Пени', 'Прочее', 'Корректировка'] },
];

function reportArticles_() {
  var all = [];
  REPORT_GROUPS.forEach(function (g) { all = all.concat(g.articles); });
  return all;
}

/** 1 -> "A", 27 -> "AA". */
function columnLetter(n) {
  var s = '';
  while (n > 0) {
    var r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

var REPORT_FIRST_ROW = 3; // rows 1–2 are headers
var REPORT_NO_BILL_YET = 'ЕПД ещё нет';

function sumifsBill_(month, article) {
  return 'SUMIFS(\'' + TAB.bills + '\'!I:I,\'' + TAB.bills + '\'!A:A,"' + month + '",\'' + TAB.bills + '\'!D:D,"' + article + '")';
}

function sumifsTenant_(month, article) {
  return 'SUMIFS(\'' + TAB.charges + '\'!G:G,\'' + TAB.charges + '\'!B:B,"' + month + '",\'' + TAB.charges + '\'!C:C,"' + article + '")';
}

/**
 * Report sheet layout: two header rows, one formula row per month (sheet rows from 3),
 * then one SUM row per year. Columns: A month; per group "по ЕПД" | "арендатор";
 * then totals "по ЕПД" | "арендатор" | "собственник" | "доля арендатора".
 * `billMonths` are the months that have a ЕПД. A month without one has empty «по ЕПД», «собственник» and share cells
 * (not zeros); after the last ЕПД its «по ЕПД» total says that the bill is still to come. Year totals count only
 * months with a ЕПД, in every column, so «по ЕПД» − «арендатор» = «собственник» holds in them too. The share is
 * narrower: only months with tenant payments, in the month cell and in the year row.
 */
function reportLayout(months, billMonths) {
  var n = REPORT_GROUPS.length;
  var header1 = ['Месяц'];
  var header2 = [''];
  REPORT_GROUPS.forEach(function (gr) { header1.push(gr.title, ''); header2.push('по ЕПД', 'арендатор'); });
  header1.push('Итого', '', '', '');
  header2.push('по ЕПД', 'арендатор', 'собственник', 'доля арендатора');

  var billTotalCol = columnLetter(2 + 2 * n);
  var tenantTotalCol = columnLetter(3 + 2 * n);
  var hasBill = function (m) { return billMonths.indexOf(m) >= 0; };
  var lastBillMonth = billMonths.slice().sort().pop() || '';
  var noBillText = function (m) { return m > lastBillMonth ? REPORT_NO_BILL_YET : ''; };

  var totalsFor = function (rowNo, month) {
    var bills = [];
    var tenants = [];
    for (var i = 0; i < n; i++) {
      bills.push(columnLetter(2 + 2 * i) + rowNo);
      tenants.push(columnLetter(3 + 2 * i) + rowNo);
    }
    var R = billTotalCol + rowNo;
    var S = tenantTotalCol + rowNo;
    // No ЕПД for the month: the owner's part is unknown, not «минус всё начисленное арендатору».
    if (!hasBill(month)) return [noBillText(month), '=' + tenants.join('+'), '', ''];
    return ['=' + bills.join('+'), '=' + tenants.join('+'), '=IF(' + R + '>0,' + R + '-' + S + ',"")',
      '=IF(AND(' + R + '>0,' + S + '<>0),' + S + '/' + R + ',"")'];
  };

  var rows = months.map(function (m, idx) {
    var rowNo = REPORT_FIRST_ROW + idx;
    var row = [m];
    REPORT_GROUPS.forEach(function (gr) {
      if (!hasBill(m)) {
        row.push('');
      } else if (gr.title === 'Перерасчёты') {
        row.push('=SUMIFS(\'' + TAB.bills + '\'!J:J,\'' + TAB.bills + '\'!A:A,"' + m + '",\'' + TAB.bills + '\'!E:E,"<>' + CATEGORY_LABEL.insurance + '")');
      } else {
        row.push('=' + gr.articles.map(function (a) { return sumifsBill_(m, a); }).join('+'));
      }
      row.push('=' + gr.articles.map(function (a) { return sumifsTenant_(m, a); }).join('+'));
    });
    return row.concat(totalsFor(rowNo, m));
  });

  var years = [];
  months.forEach(function (m) { if (years.indexOf(m.slice(0, 4)) < 0) years.push(m.slice(0, 4)); });
  years.forEach(function (y) {
    var ofYear = months.filter(function (m) { return m.slice(0, 4) === y; });
    var first = REPORT_FIRST_ROW + months.indexOf(ofYear[0]);
    var last = first + ofYear.length - 1;
    var row = [y];
    if (!ofYear.some(hasBill)) {
      while (row.length < header1.length) row.push('');
      row[1 + 2 * n] = noBillText(ofYear[ofYear.length - 1]);
      rows.push(row);
      return;
    }
    var R = billTotalCol + first + ':' + billTotalCol + last;
    for (var c = 2; c <= 3 + 2 * n + 1; c++) {
      var L = columnLetter(c);
      var range = L + first + ':' + L + last;
      // «арендатор» columns are the odd ones up to the total: count them only where there is a ЕПД to compare with.
      var tenant = c % 2 === 1 && c <= 3 + 2 * n;
      row.push(tenant ? '=SUMIF(' + R + ',">0",' + range + ')' : '=SUM(' + range + ')');
    }
    var S = tenantTotalCol + first + ':' + tenantTotalCol + last;
    // The share only over months the tenant paid something in: a ЕПД from before the tenant's history is not one.
    var paid = R + ',">0",' + S + ',"<>0"';
    var paidBills = 'SUMIFS(' + R + ',' + paid + ')';
    row.push('=IF(' + paidBills + '>0,SUMIFS(' + S + ',' + paid + ')/' + paidBills + ',"")');
    rows.push(row);
  });
  return { header1: header1, header2: header2, rows: rows, yearsStartRow: REPORT_FIRST_ROW + months.length + 1 };
}

/** {month: {bill, tenant}} from «ЕПД» rows and «Начисления» rows. */
function monthlySummary(billRows, chargeRows) {
  var articles = reportArticles_();
  var out = {};
  var at = function (m) { return out[m] || (out[m] = { bill: 0, tenant: 0 }); };
  billRows.forEach(function (r) {
    var s = at(r[0]);
    if (articles.indexOf(r[3]) >= 0) s.bill += Number(r[8]) || 0;
    if (r[4] !== CATEGORY_LABEL.insurance) s.bill += Number(r[9]) || 0;
  });
  chargeRows.forEach(function (r) {
    if (articles.indexOf(r[2]) >= 0) at(r[1]).tenant += Number(r[6]) || 0;
  });
  Object.keys(out).forEach(function (m) {
    out[m].bill = round2(out[m].bill);
    out[m].tenant = round2(out[m].tenant);
  });
  return out;
}
