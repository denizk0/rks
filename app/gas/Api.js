// Web app: pure save helpers + google.script.run endpoints (Apps Script).

function withUploadedBill(state, bill) {
  if (!bill || state.bills.some(function (b) { return b.month === bill.month; })) return state;
  var copy = {};
  Object.keys(state).forEach(function (k) { copy[k] = state[k]; });
  copy.bills = state.bills.concat([bill]);
  return copy;
}

function assertNewInvoiceId(invoices, id) {
  if (invoices.some(function (i) { return i.id === id; })) throw new Error('Счёт ' + id + ' уже сохранён');
}

/** An invoice needs an explicit input: an uploaded EPD and/or meter readings. */
function assertHasInput(payload) {
  if (!payload || (!payload.bill && !payload.readings)) {
    throw new Error('Загрузите квитанцию ЕПД и/или введите показания счётчиков');
  }
}

function describeInvoice_(inv) {
  var parts = [];
  if (inv.period) parts.push('показания ' + inv.period.from + ' → ' + inv.period.to + ', тарифы ЕПД ' + inv.tariffMonth);
  if (inv.billMonths.length) parts.push('ЕПД ' + inv.billMonths.join(', '));
  inv.recalcLines.forEach(function (r) {
    parts.push((r.included ? '+' : 'без') + ' перерасчёт ' + r.service + ' ' + formatMoney(r.amount));
  });
  if (inv.adjustment) parts.push(inv.adjustment.description + ' ' + formatMoney(inv.adjustment.amount));
  return parts.join('; ');
}

function normalizeReadings_(r) {
  if (!r) return null;
  return { date: r.date, month: r.month || monthOf(r.date), cold: r.cold, hot: r.hot, day: r.day, night: r.night };
}

/**
 * What goes to Drive for one save (pure; Store.js writes it). The bill file only for a bill month the sheet
 * doesn't have yet; photos only with readings.
 */
function driveFilesFor_(state, payload, pdf) {
  var bill = payload.bill;
  var billIsNew = bill && !state.bills.some(function (b) { return b.month === bill.month; });
  var readings = normalizeReadings_(payload.readings);
  return {
    bill: billIsNew && payload.billFile && payload.billFile.base64
      ? { month: bill.month, name: payload.billFile.name, base64: payload.billFile.base64 } : null,
    readings: readings ? { date: readings.date, photos: payload.photos || [] } : null,
    pdf: pdf,
  };
}

/** Rows to append for one saved invoice; `state` is the sheet state before the upload. */
function buildSaveRecords(state, payload, invoice, refs) {
  var readings = normalizeReadings_(payload.readings);
  var bill = payload.bill;
  var storeBill = bill && !state.bills.some(function (b) { return b.month === bill.month; });
  return {
    readingRow: readings ? readingToRow({ date: readings.date, month: readings.month, cold: readings.cold, hot: readings.hot,
      day: readings.day, night: readings.night, source: 'приложение', photos: refs.photosUrl || '', comment: '' }) : null,
    billRows: storeBill ? billToRows(bill, refs.billFileUrl || (payload.billFile && payload.billFile.name) || '') : [],
    invoiceRow: invoiceToRow(invoice, { rent: '', breakdown: describeInvoice_(invoice), comment: invoice.warnings.join('; '), pdf: refs.pdfUrl || '' }),
    chargeRows: invoiceCharges(invoice).map(chargeToRow),
  };
}

// ---- Apps Script endpoints ----

/** The old page by default; the three-step wizard (Wizard.html) only with ?ui=wizard. */
function doGet(e) {
  var wizard = !!(e && e.parameter && e.parameter.ui === 'wizard');
  return HtmlService.createTemplateFromFile(wizard ? 'Wizard' : 'Index').evaluate()
    .setTitle(wizard ? 'RKS — счёт арендатору (новая версия)' : 'RKS — счёт арендатору')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function include(name) {
  return HtmlService.createHtmlOutputFromFile(name).getContent();
}

function apiGetState() {
  var st = loadState(openBook());
  var latest = latestBill(st.bills);
  return {
    lastReadings: st.lastReadings,
    lastInvoice: st.lastInvoice ? { id: st.lastInvoice.id, total: st.lastInvoice.total, from: st.lastInvoice.from, to: st.lastInvoice.to } : null,
    pendingMonths: pendingBills(st.bills, st.invoicedMonths).map(function (b) { return b.month; }),
    latestBillMonth: latest ? latest.month : null,
    firstBillableMonth: FIRST_BILLABLE_MONTH,
    settings: { hasKey: hasApiKey(), model: getSetting('MODEL_NAME') || DEFAULT_MODEL, footer: getSetting('INVOICE_FOOTER') || '' },
  };
}

function apiParseBill(items) {
  var bill;
  try {
    bill = parseBill(items);
  } catch (e) {
    return { error: e.message, code: e.code || '' };
  }
  var st = loadState(openBook());
  return {
    bill: bill,
    stored: st.bills.some(function (b) { return b.month === bill.month; }),
    invoiced: st.invoicedMonths.indexOf(bill.month) >= 0,
    billable: bill.month >= FIRST_BILLABLE_MONTH,
  };
}

function apiReadMeters(req) {
  var empty = { cold: null, hot: null, day: null, night: null };
  var pp;
  try {
    pp = postprocessMeterResults(geminiReadMeters(req.images), req.images.length);
  } catch (e) {
    return { error: e.message, readings: empty, byImage: [], issues: [], errors: [], warnings: [] };
  }
  var st = loadState(openBook());
  var v = { errors: [], warnings: [] };
  if (st.lastReadings && req.date) {
    v = validateReadings(st.lastReadings, normalizeReadings_({ date: req.date, cold: pp.readings.cold, hot: pp.readings.hot,
      day: pp.readings.day, night: pp.readings.night }), st.typical);
  }
  return { readings: pp.readings, byImage: pp.byImage, issues: pp.issues, errors: v.errors, warnings: v.warnings };
}

function prepareInvoice_(st, payload) {
  assertHasInput(payload);
  var readings = normalizeReadings_(payload.readings);
  var v = { errors: [], warnings: [] };
  if (readings) v = validateReadings(st.lastReadings, readings, st.typical);
  if (v.errors.length) return { errors: v.errors, warnings: v.warnings };
  var invoice = computeInvoice(withUploadedBill(st, payload.bill), {
    date: payload.date, readings: readings, recalcOverrides: payload.recalcOverrides || {}, adjustment: payload.adjustment || null,
  });
  var errors = [];
  if (st.invoices.some(function (i) { return i.id === invoice.id; })) errors.push('Счёт ' + invoice.id + ' уже сохранён');
  return { invoice: invoice, errors: errors, warnings: v.warnings.concat(invoice.warnings) };
}

function apiPreviewInvoice(payload) {
  try {
    var st = loadState(openBook());
    var p = prepareInvoice_(st, payload);
    if (!p.invoice) return p;
    p.html = invoiceHtml(invoiceView(p.invoice, st.lastInvoice, getSetting('INVOICE_FOOTER') || ''));
    p.monthText = 'за ' + monthNameRu(invoiceMonth(p.invoice));
    return p;
  } catch (e) {
    return { errors: [e.message], warnings: [] };
  }
}

function apiSaveInvoice(payload) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var ss = openBook();
    var st = loadState(ss);
    var p = prepareInvoice_(st, payload);
    if (!p.invoice || p.errors.length) return { errors: p.errors, warnings: p.warnings };
    assertNewInvoiceId(st.invoices, p.invoice.id);
    var view = invoiceView(p.invoice, st.lastInvoice, getSetting('INVOICE_FOOTER') || '');
    var pdf = renderInvoicePdf(view, p.invoice.id);
    var refs = saveInvoiceFiles(p.invoice.id, driveFilesFor_(st, payload, pdf));
    appendRecords(ss, buildSaveRecords(st, payload, p.invoice, refs));
    rebuildReport(ss);
    var warnings = p.warnings.slice();
    try {
      rebuildCatalog(ss);
    } catch (e) {
      // The invoice is already saved; a stale file list must not turn that into an error.
      warnings.push('Список файлов не обновлён: ' + e.message + ' (меню RKS → Обновить список файлов)');
    }
    return { id: p.invoice.id, total: p.invoice.total, pdfBase64: Utilities.base64Encode(pdf.getBytes()), pdfName: pdf.getName(),
      folderUrl: refs.folderUrl, errors: [], warnings: warnings };
  } catch (e) {
    return { errors: [e.message], warnings: [] };
  } finally {
    lock.releaseLock();
  }
}

function apiSaveSettings(s) {
  setSettings(s || {});
  return { hasKey: hasApiKey(), model: getSetting('MODEL_NAME') || DEFAULT_MODEL, footer: getSetting('INVOICE_FOOTER') || '' };
}

function apiListInvoices() {
  return pastInvoices(loadState(openBook()).invoices);
}

/** PDF of any saved or historical invoice, rebuilt from «Счета» and «Начисления». */
function apiInvoicePdf(id) {
  try {
    var ss = openBook();
    var st = loadState(ss);
    var s = st.invoices.filter(function (i) { return i.id === id; })[0];
    if (!s) return { errors: ['Счёт ' + id + ' не найден'] };
    var charges = readRows_(ss, 'charges').filter(function (r) { return r[0] === id; }).map(rowToCharge);
    var view = invoiceView(invoiceFromRecords(s, charges), previousSummary(st.invoices, id), getSetting('INVOICE_FOOTER') || '');
    var pdf = renderInvoicePdf(view, id);
    return { pdfBase64: Utilities.base64Encode(pdf.getBytes()), pdfName: pdf.getName(), errors: [] };
  } catch (e) {
    return { errors: [e.message] };
  }
}
