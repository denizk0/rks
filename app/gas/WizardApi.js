// The three-step wizard (Wizard.html, opened with ?ui=wizard): pure helpers + read-only endpoints.
// Named WizardApi.js, not Wizard.js: Apps Script names files without the extension, and Wizard.html exists.
// Saving and the invoice calculation are the same as on the old page (apiPreviewInvoice / apiSaveInvoice).
// Spec: docs/superpowers/specs/2026-12-01-landlord-wizard-design.md

var WIZARD_METER_LABELS = {
  cold: 'Холодная вода',
  hot: 'Горячая вода',
  sewage: 'Водоотведение (канализация)',
  day: 'Электричество днём (T1)',
  night: 'Электричество ночью (T2)',
};

// Bill lines the tenant never pays for (the owner does); step 1 lists them apart.
var WIZARD_OWNER_CATEGORIES = ['owner', 'odn', 'insurance', 'other'];

/** What step 1 shows about one bill: meter tariffs, what goes into the invoice whole, recalculations, the rest. */
function wizardTariffs(bill) {
  var lines = bill.lines || [];
  var meters = INVOICE_METER_LINES.map(function (m) {
    var line = lines.filter(function (l) { return l.article === m.article; })[0];
    var tariff = line && line.tariff > 0 ? line.tariff : null;
    return { key: m.key, label: WIZARD_METER_LABELS[m.key], unitText: '₽ за ' + m.unit,
      tariff: tariff, tariffText: tariff === null ? '—' : formatMoney(tariff) };
  });
  var whole = lines.filter(function (l) { return l.category === 'tenant-bill' && l.charged > 0; }).map(function (l) {
    return { label: INVOICE_BILL_LABELS[l.article] || l.article, amount: l.charged, amountText: formatMoney(l.charged) };
  });
  var reasons = {};
  (bill.recalcDetails || []).forEach(function (d) { reasons[d.service] = d.reason; });
  var recalcs = lines.filter(function (l) { return l.recalc && l.category !== 'insurance'; }).map(function (l) {
    return { label: l.service, reason: reasons[l.service] || '', amountText: formatMoney(l.recalc),
      included: RECALC_DEFAULT_CATEGORIES.indexOf(l.category) >= 0 };
  });
  var owner = lines.filter(function (l) { return WIZARD_OWNER_CATEGORIES.indexOf(l.category) >= 0 && l.charged; });
  var ownerTotal = owner.reduce(function (s, l) { return s + l.charged; }, 0);
  var checks = bill.checks || [];
  var problems = checks.filter(function (c) { return !c.ok; }).map(function (c) { return c.message; });
  return {
    month: bill.month, monthText: monthNameRu(bill.month),
    meters: meters, whole: whole, recalcs: recalcs,
    ownerOnly: owner.map(function (l) { return { label: l.service, amountText: formatMoney(l.charged) }; }),
    ownerTotalText: formatMoney(ownerTotal),
    checkText: checks.length && !problems.length ? 'Квитанция прочитана, суммы сходятся.' : null,
    problems: problems,
  };
}

/** The uploaded bill's status in plain words; `usable` = it goes into the new invoice (as on the old page). */
function wizardBillStatus(r) {
  if (!r.billable) {
    return { usable: false, text: 'Старая квитанция (раньше чем ' + monthNameRu(FIRST_BILLABLE_MONTH) + ') — только для справки, в счёт не войдёт.' };
  }
  if (r.invoiced) return { usable: false, text: 'Эта квитанция уже вошла в счёт раньше — загружать её снова не нужно.' };
  if (r.stored) return { usable: true, text: 'Эта квитанция уже загружена раньше и ещё не выставлена — войдёт в счёт.' };
  return { usable: true, text: 'Новая квитанция — войдёт в счёт.' };
}

/** apiParseBill's answer for one parsed bill, plus what the wizard shows about it. */
function wizardParsedBill(st, bill) {
  var r = {
    bill: bill,
    stored: st.bills.some(function (b) { return b.month === bill.month; }),
    invoiced: st.invoicedMonths.indexOf(bill.month) >= 0,
    billable: bill.month >= FIRST_BILLABLE_MONTH,
  };
  r.status = wizardBillStatus(r);
  r.tariffs = wizardTariffs(bill);
  // The invoice takes its tariffs from the newest bill it knows (see computeInvoice).
  var latest = latestBill(r.status.usable ? withUploadedBill(st, bill).bills : st.bills);
  r.tariffsMonth = latest ? latest.month : null;
  r.otherPending = pendingBills(st.bills, st.invoicedMonths)
    .map(function (b) { return b.month; })
    .filter(function (m) { return m !== bill.month; });
  return r;
}

/** Start state of the wizard: what apiGetState gives, plus the tariffs of the latest saved bill. */
function wizardStateFrom(st, settings) {
  var latest = latestBill(st.bills);
  return {
    lastReadings: st.lastReadings,
    lastInvoice: st.lastInvoice ? { id: st.lastInvoice.id, total: st.lastInvoice.total, from: st.lastInvoice.from, to: st.lastInvoice.to } : null,
    pendingMonths: pendingBills(st.bills, st.invoicedMonths).map(function (b) { return b.month; }),
    latestBillMonth: latest ? latest.month : null,
    firstBillableMonth: FIRST_BILLABLE_MONTH,
    settings: settings,
    tariffs: latest ? wizardTariffs(latest) : null,
    invoiceCount: st.invoices.length,
  };
}

/** HTML of a saved invoice (the same view as its PDF); `charges` are that invoice's «Начисления» rows. */
function savedInvoiceHtml(st, charges, id, footer) {
  var s = st.invoices.filter(function (i) { return i.id === id; })[0];
  if (!s) return { errors: ['Счёт ' + id + ' не найден'] };
  var view = invoiceView(invoiceFromRecords(s, charges), previousSummary(st.invoices, id), footer);
  return { html: invoiceHtml(view), errors: [] };
}

// ---- Apps Script endpoints (read only) ----

function apiWizardState() {
  return wizardStateFrom(loadState(openBook()),
    { hasKey: hasApiKey(), model: getSetting('MODEL_NAME') || DEFAULT_MODEL, footer: getSetting('INVOICE_FOOTER') || '' });
}

function apiWizardParseBill(items) {
  var bill;
  try {
    bill = parseBill(items);
  } catch (e) {
    return { error: e.message, code: e.code || '' };
  }
  return wizardParsedBill(loadState(openBook()), bill);
}

function apiInvoiceHtml(id) {
  try {
    var ss = openBook();
    var charges = readRows_(ss, 'charges').filter(function (r) { return r[0] === id; }).map(rowToCharge);
    return savedInvoiceHtml(loadState(ss), charges, id, getSetting('INVOICE_FOOTER') || '');
  } catch (e) {
    return { errors: [e.message] };
  }
}
