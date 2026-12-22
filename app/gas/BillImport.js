// «Старые квитанции» (wizard): ЕПД of any month are stored in «ЕПД» and Drive without readings and without an
// invoice. A month the sheet already has is never touched. Pure planning above, endpoints below.
// Spec: docs/superpowers/specs/2026-11-30-rks-tenant-billing-design.md, «Загрузка старых квитанций».

/** Failed checks that keep a bill out. The tariffs matter only for a month that a new invoice will use. */
function billImportBlockers_(bill) {
  return (bill.checks || []).filter(function (c) {
    return !c.ok && c.level === 'error' && (c.code !== 'tariffs' || bill.month >= FIRST_BILLABLE_MONTH);
  }).map(function (c) { return c.message; });
}

/**
 * What to do with each uploaded file. `parsed`: [{name, bill} | {name, error}], `storedMonths`: months in «ЕПД».
 * status: 'new' (carries `bill`) | 'exists' | 'duplicate' (second file of one month) | 'unreadable'.
 */
function planBillImport(storedMonths, parsed) {
  var taken = {};
  return parsed.map(function (p) {
    var out = { name: p.name, month: '', monthText: '', totalText: '', status: 'unreadable', text: '', notes: [] };
    if (!p.bill) {
      out.text = 'не читается: ' + p.error;
      return out;
    }
    var bill = p.bill;
    out.month = bill.month;
    out.monthText = monthNameRu(bill.month);
    out.totalText = formatMoney((bill.totals && bill.totals.charged) || 0);
    var blockers = billImportBlockers_(bill);
    if (storedMonths.indexOf(bill.month) >= 0) {
      out.status = 'exists';
      out.text = 'уже есть в таблице — пропущу';
    } else if (taken[bill.month]) {
      out.status = 'duplicate';
      out.text = 'второй файл за этот месяц — пропущу';
    } else if (blockers.length) {
      out.text = 'не читается: ' + blockers.join('; ');
    } else {
      taken[bill.month] = true;
      out.status = 'new';
      out.text = bill.month >= FIRST_BILLABLE_MONTH ? 'новая — войдёт в следующий счёт' : 'новая — только для отчёта';
      out.notes = (bill.checks || []).filter(function (c) { return !c.ok && c.level === 'warning'; })
        .map(function (c) { return c.message; });
      out.bill = bill;
    }
    return out;
  });
}

// ---- Apps Script endpoints ----

/** `files`: [{name, items}] (pdf.js text items of page 1) or [{name, error}] when the browser can't open one. */
function planBillFiles_(ss, files) {
  var stored = loadState(ss).bills.map(function (b) { return b.month; });
  return planBillImport(stored, files.map(function (f) {
    if (f.error) return { name: f.name, error: f.error };
    try {
      return { name: f.name, bill: parseBill(f.items) };
    } catch (e) {
      return { name: f.name, error: e.message };
    }
  }));
}

/** The list the page shows before anything is written. */
function apiCheckOldBills(files) {
  var plan = planBillFiles_(openBook(), files);
  plan.forEach(function (p) { delete p.bill; });
  return { files: plan };
}

/**
 * Writes the new months: the PDF to ЕПД/<YYYY-MM-01>/ and its rows to «ЕПД». Plans again under the lock, so a month
 * stored in the meantime is skipped. One bad file does not stop the others; a repeated run skips what is saved.
 * `files`: [{name, items, base64}].
 */
function apiSaveOldBills(files) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var ss = openBook();
    var plan = planBillFiles_(ss, files);
    var root = null;
    var saved = 0;
    plan.forEach(function (p, i) {
      if (p.status !== 'new') return;
      try {
        root = root || rksRootFolder_();
        var url = saveBillFile(root, { month: p.month, name: files[i].name, base64: files[i].base64 });
        appendRows_(ss, 'bills', billToRows(p.bill, url));
        p.status = 'saved';
        p.text = 'записана';
        saved++;
      } catch (e) {
        p.status = 'failed';
        p.text = 'не записана: ' + e.message;
      }
    });
    plan.forEach(function (p) { delete p.bill; });
    var warnings = [];
    if (saved) {
      try {
        rebuildReport(ss);
      } catch (e) {
        warnings.push('Отчёт не перестроен: ' + e.message + ' (меню RKS → Перестроить отчёт)');
      }
      try {
        rebuildCatalog(ss);
      } catch (e) {
        warnings.push('Список файлов не обновлён: ' + e.message + ' (меню RKS → Обновить список файлов)');
      }
    }
    return { files: plan, saved: saved, warnings: warnings };
  } finally {
    lock.releaseLock();
  }
}
