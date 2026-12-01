// Drive folder and file names (pure). The Drive tree mirrors the local inbox conventions, and files keep the
// names they were uploaded with:
//   ЕПД/YYYY-MM-01/            one bill per month      (inbox/bills/YYYY-MM-01)
//   Показания/YYYY-MM-DD/      photos of one reading   (inbox/readings/YYYY-MM-DD)
//   Счета/YYYY-MM-DD/          invoice PDF             (inbox/invoices/YYYY-MM-DD; date = reading date, or invoice date)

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
 * What a reading photo shows, as plain text: «ХВС», «ГВС», «Электричество день», «Электричество ночь».
 * Stored as the Drive description of the photo (its name is whatever it was uploaded as); '' if the meter is unknown.
 */
function meterNote(meterKey) {
  return meterKey && METERS[meterKey] ? METERS[meterKey].short : '';
}

/** A file name Drive accepts: no path separators or control characters, no edge spaces. */
function safeFileName_(name) {
  return String(name === null || name === undefined ? '' : name).replace(/[\\/\u0000-\u001f]/g, '').trim();
}

/** "IMG.jpg", " (2)" -> "IMG (2).jpg". */
function withSuffix_(name, suffix) {
  var m = /^(.*?)(\.[^.]+)?$/.exec(name);
  return m[1] + suffix + (m[2] || '');
}

/**
 * File names for the photos of one reading: the name each photo was uploaded with (the page already turns
 * «IMG_0042.HEIC» into «IMG_0042.jpg» when it re-encodes the photo). A photo without a name is «Фото N.jpg»
 * (N is its 1-based position); a name that is already taken by an earlier photo of the same reading gets « (2)»,
 * « (3)» … before the extension, so two cameras' «IMG_0001.jpg» never overwrite each other.
 */
function photoFileNames(photos) {
  var taken = {};
  return photos.map(function (p, i) {
    var name = safeFileName_(p.name) || 'Фото ' + (i + 1);
    if (!/\.[A-Za-z0-9]{2,5}$/.test(name)) name += '.' + photoExt_(p.mimeType);
    var out = name;
    for (var n = 2; taken[out.toLowerCase()]; n++) out = withSuffix_(name, ' (' + n + ')');
    taken[out.toLowerCase()] = true;
    return out;
  });
}
