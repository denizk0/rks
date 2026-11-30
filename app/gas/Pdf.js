// Invoice PDF (Apps Script only): HTML -> PDF via Google's converter.

function renderInvoicePdf(view, id) {
  var html = Utilities.newBlob(invoiceHtml(view), 'text/html', 'invoice.html');
  return html.getAs('application/pdf').setName('Счёт ЖКУ ' + id + '.pdf');
}
