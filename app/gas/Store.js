// Drive archive (Apps Script only): RKS/Счета/<ID>/ with the EPD, photos and the invoice PDF.

function rksRootFolder_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('DRIVE_FOLDER_ID');
  if (id) {
    try { return DriveApp.getFolderById(id); } catch (e) { /* folder was removed — create a new one */ }
  }
  var folder = DriveApp.createFolder('RKS');
  props.setProperty('DRIVE_FOLDER_ID', folder.getId());
  return folder;
}

function childFolder_(parent, name) {
  var it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}

function saveInvoiceFiles(id, files) {
  var folder = childFolder_(childFolder_(rksRootFolder_(), 'Счета'), id);
  var billFileUrl = '';
  if (files.billFile && files.billFile.base64) {
    billFileUrl = folder.createFile(Utilities.newBlob(Utilities.base64Decode(files.billFile.base64), 'application/pdf',
      files.billFile.name || 'ЕПД.pdf')).getUrl();
  }
  (files.photos || []).forEach(function (p, i) {
    folder.createFile(Utilities.newBlob(Utilities.base64Decode(p.base64), p.mimeType || 'image/jpeg', p.name || ('фото-' + (i + 1) + '.jpg')));
  });
  var pdfUrl = files.pdf ? folder.createFile(files.pdf).getUrl() : '';
  return { folderUrl: folder.getUrl(), pdfUrl: pdfUrl, billFileUrl: billFileUrl };
}
