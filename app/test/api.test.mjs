import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { BILLS_DIR, billPath, loadGas } from './gas-context.mjs';
import { pdfToItems } from '../tools/pdf-items.mjs';

const g = loadGas();
const nov = g.parseBill(await pdfToItems(billPath('2026-11')));
const last = { date: '2026-11-20', month: '2026-11', cold: 289.303, hot: 95.028, day: 4983.49, night: 1923.67 };
const dec = { date: '2026-12-20', month: '2026-12', cold: 298.5, hot: 99.5, day: 5100.0, night: 1980.0 };
const refs = { folderUrl: 'https://drive/folder', photosUrl: 'https://drive/photos', pdfUrl: 'https://drive/pdf', billFileUrl: 'https://drive/bill' };
const payload = { bill: nov, billFile: { name: 'ЕПД.pdf', base64: '' }, photos: [], readings: dec, date: '2026-12-21', recalcOverrides: {}, adjustment: null };
const col = name => g.INVOICES_HEADERS.indexOf(name);

function scenario(stored) {
  const state = { bills: stored ? [nov] : [], invoices: [], invoicedMonths: [], lastReadings: last };
  const s = g.withUploadedBill(state, nov);
  const inv = g.computeInvoice(s, payload);
  return g.buildSaveRecords(state, payload, inv, refs);
}

test('December save records: reading, invoice and 9 charge rows', () => {
  const r = scenario(true);
  assert.equal(r.readingRow[0], '2026-12-20');
  assert.equal(r.readingRow[6], 'приложение');
  assert.equal(r.readingRow[7], refs.photosUrl);
  assert.equal(r.invoiceRow[col('ID')], '2026-12-20');
  assert.equal(r.invoiceRow[col('Итого ЖКУ')], 5239.82);
  assert.equal(r.invoiceRow[col('ЕПД (месяцы)')], '2026-11');
  assert.equal(r.invoiceRow[col('PDF')], refs.pdfUrl);
  assert.equal(r.chargeRows.length, 9);
});

test('EPD rows are written only when the month is not stored yet', () => {
  assert.equal(scenario(true).billRows.length, 0);
  const fresh = scenario(false).billRows;
  assert.equal(fresh.length, 18);
  assert.equal(fresh[0][14], refs.billFileUrl);
});

test('bill-only save has no reading row', () => {
  const state = { bills: [nov], invoices: [], invoicedMonths: [], lastReadings: last };
  const p = { ...payload, readings: null };
  const r = g.buildSaveRecords(state, p, g.computeInvoice(state, p), refs);
  assert.equal(r.readingRow, null);
  assert.equal(r.invoiceRow[col('ID')], '2026-12-21');
});

test('withUploadedBill does not duplicate a stored month', () => {
  const state = { bills: [nov], invoices: [], invoicedMonths: [], lastReadings: last };
  assert.equal(g.withUploadedBill(state, nov).bills.length, 1);
  assert.equal(g.withUploadedBill({ ...state, bills: [] }, nov).bills.length, 1);
  assert.equal(g.withUploadedBill(state, null).bills.length, 1);
});

test('a second save of the same invoice ID is rejected', () => {
  assert.throws(() => g.assertNewInvoiceId([{ id: '2026-12-20' }], '2026-12-20'), { message: 'Счёт 2026-12-20 уже сохранён' });
  assert.doesNotThrow(() => g.assertNewInvoiceId([{ id: '2026-11-20' }], '2026-12-20'));
});

test('nothing entered: no uploaded EPD and no readings is rejected even if a stored EPD is pending', () => {
  assert.throws(() => g.assertHasInput({ bill: null, readings: null }), { message: 'Загрузите квитанцию ЕПД и/или введите показания счётчиков' });
  assert.doesNotThrow(() => g.assertHasInput({ bill: nov, readings: null }));
  assert.doesNotThrow(() => g.assertHasInput({ bill: null, readings: dec }));
});
