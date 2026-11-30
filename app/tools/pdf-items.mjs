// PDF -> positioned text items of the first page, the same shape the web
// page sends to the server: {str, x, y, w}, y measured from the top (pt).
import fs from 'node:fs';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

const r1 = v => Math.round(v * 10) / 10;

export async function pdfToItems(path) {
  const data = new Uint8Array(fs.readFileSync(path));
  const doc = await getDocument({ data, disableFontFace: true, useSystemFonts: false, verbosity: 0 }).promise;
  const page = await doc.getPage(1);
  const viewport = page.getViewport({ scale: 1 });
  const content = await page.getTextContent();
  const items = content.items
    .filter(i => i.str && i.str.trim())
    .map(i => ({ str: i.str, x: r1(i.transform[4]), y: r1(viewport.height - i.transform[5]), w: r1(i.width) }));
  await doc.destroy();
  return items;
}
