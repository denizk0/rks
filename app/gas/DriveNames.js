// Drive folder and file names (pure). The Drive tree mirrors the local inbox conventions:
//   ЕПД/YYYY-MM-01/            one bill per month      (inbox/bills/YYYY-MM-01)
//   Показания/YYYY-MM-DD/      photos of one reading   (inbox/readings/YYYY-MM-DD)
//   Счета/<ID>/                invoice PDF             (ID = reading date, or invoice date)
//   Архив/                     manual backup, never written by the app

/** "2026-11" -> "2026-11-01". */
function billFolderName(month) {
  return month + '-01';
}

/** Reading date is already "YYYY-MM-DD". */
function readingsFolderName(date) {
  return String(date);
}

function photoExt_(mimeType) {
  var t = String(mimeType || '').toLowerCase();
  if (t === 'image/png') return 'png';
  if (t === 'image/webp') return 'webp';
  return 'jpg';
}

/**
 * File names for the meter photos of one reading: «ХВС.jpg», «ГВС (носитель).jpg», «Электричество день.jpg»…
 * A photo whose meter is unknown, or a second photo of the same meter, is «Фото N.jpg» (N is its 1-based position).
 */
function photoFileNames(photos) {
  var taken = {};
  return photos.map(function (p, i) {
    var ext = photoExt_(p.mimeType);
    var meter = p.meter && METERS[p.meter] ? p.meter : null;
    if (meter && !taken[meter]) {
      taken[meter] = true;
      return METERS[meter].article + '.' + ext;
    }
    return 'Фото ' + (i + 1) + '.' + ext;
  });
}
