// Drive layout (Apps Script only). Everything lives in ONE Drive folder, «RKS»:
//   RKS/
//     <the spreadsheet>          the sheet; its bound Apps Script project moves with it
//     Счета/<ID>/                EPD, photos and the invoice PDF of each saved invoice (written by the app)
//     Архив/ЕПД/YYYY-MM-01/      EPD PDFs, mirror of the local inbox/bills (filled by hand)
//     Архив/Показания/YYYY-MM-DD/ meter photos, mirror of the local inbox/readings (filled by hand)
// organizeDrive() builds this tree and moves the spreadsheet into it. It is safe to run again.

var DRIVE_ROOT_NAME = 'RKS';
var DRIVE_INVOICES = ['Счета'];
var DRIVE_TREE = [['Счета'], ['Архив', 'ЕПД'], ['Архив', 'Показания']];

/** Folder that is the RKS root: saved id → folder holding the sheet → any folder named RKS → new. */
function rksRootFolder_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('DRIVE_FOLDER_ID');
  if (id) {
    try { return DriveApp.getFolderById(id); } catch (e) { /* folder was removed — look again */ }
  }
  var folder = findRksFolder_() || DriveApp.createFolder(DRIVE_ROOT_NAME);
  props.setProperty('DRIVE_FOLDER_ID', folder.getId());
  return folder;
}

function findRksFolder_() {
  var parents = DriveApp.getFileById(env('SPREADSHEET_ID')).getParents();
  while (parents.hasNext()) {
    var p = parents.next();
    if (p.getName() === DRIVE_ROOT_NAME) return p;
  }
  var it = DriveApp.getFoldersByName(DRIVE_ROOT_NAME);
  return it.hasNext() ? it.next() : null;
}

function childFolder_(parent, name) {
  var it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}

function folderPath_(root, names) {
  return names.reduce(function (folder, name) { return childFolder_(folder, name); }, root);
}

/** Creates the folder tree and moves the spreadsheet into RKS. Returns what it did. */
function organizeDrive() {
  var root = rksRootFolder_();
  var done = [];
  var sheetFile = DriveApp.getFileById(env('SPREADSHEET_ID'));
  var inRoot = false;
  var parents = sheetFile.getParents();
  while (parents.hasNext()) { if (parents.next().getId() === root.getId()) inRoot = true; }
  if (!inRoot) {
    sheetFile.moveTo(root);
    done.push('Таблица перенесена в папку RKS');
  }
  DRIVE_TREE.forEach(function (names) {
    var folder = root;
    names.forEach(function (name, i) {
      var it = folder.getFoldersByName(name);
      if (!it.hasNext()) done.push('Создана папка ' + names.slice(0, i + 1).join('/'));
      folder = childFolder_(folder, name);
    });
  });
  return { folderUrl: root.getUrl(), movedSheet: !inRoot, done: done };
}

function saveInvoiceFiles(id, files) {
  var folder = childFolder_(folderPath_(rksRootFolder_(), DRIVE_INVOICES), id);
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
