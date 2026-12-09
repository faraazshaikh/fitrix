// Just enough of .xlsx to read a plain table: the first sheet, as rows of cell values. An .xlsx is a
// zip of XML files; this reads the zip's central directory, inflates the two parts it needs
// (xl/sharedStrings.xml and the first worksheet) with node:zlib, and pulls the cells out with
// regular expressions. No styles, formulas are read as their cached values, dates stay numbers.
// It exists so the food import (foods-import.js) needs no new dependency.
import { inflateRawSync } from 'node:zlib';

const MAX_ENTRY = 64 * 1024 * 1024; // refuse to inflate anything bigger than this

/** The zip's entries by name: { name: Buffer }. Only stored (0) and deflated (8) entries. */
export function unzip(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) throw new Error('not a zip file');
  // End of central directory: signature 0x06054b50, searched backwards past a possible comment.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('not a zip file');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out = {};
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new Error('broken zip directory');
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const usize = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28), extraLen = buf.readUInt16LE(p + 30), commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    p += 46 + nameLen + extraLen + commentLen;
    if (local + 30 > buf.length || buf.readUInt32LE(local) !== 0x04034b50) throw new Error('broken zip entry');
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + csize);
    if (usize > MAX_ENTRY) throw new Error('zip entry too large');
    if (method === 0) out[name] = Buffer.from(raw);
    else if (method === 8) out[name] = inflateRawSync(raw, { maxOutputLength: MAX_ENTRY });
    // other methods (encrypted, bzip2…) are skipped: an .xlsx never uses them
  }
  return out;
}

const decode = s => s
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&amp;/g, '&');

/** The text of every <si> in sharedStrings.xml, in order (rich-text runs joined). */
export function sharedStrings(xml) {
  const out = [];
  for (const m of xml.matchAll(/<si>([\s\S]*?)<\/si>/g)) {
    out.push([...m[1].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(t => decode(t[1])).join(''));
  }
  return out;
}

const colIndex = ref => {
  let n = 0;
  for (const ch of ref.replace(/\d+$/, '')) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
};

/** Rows of the sheet XML as arrays (sparse cells become null). Numbers come back as numbers. */
export function sheetRows(xml, strings = []) {
  const rows = [];
  for (const r of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const row = [];
    for (const c of r[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = c[1], body = c[2] || '';
      const ref = /\br="([A-Z]+\d+)"/.exec(attrs);
      const type = (/\bt="(\w+)"/.exec(attrs) || [])[1];
      const i = ref ? colIndex(ref[1]) : row.length;
      let v = null;
      if (type === 'inlineStr') v = decode([...body.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(t => t[1]).join(''));
      else {
        const raw = (/<v>([\s\S]*?)<\/v>/.exec(body) || [])[1];
        if (raw != null) {
          if (type === 's') v = strings[Number(raw)] ?? null;
          else if (type === 'str' || type === 'e') v = decode(raw);
          else if (type === 'b') v = raw === '1';
          else { const n = Number(raw); v = Number.isFinite(n) ? n : decode(raw); }
        }
      }
      while (row.length < i) row.push(null);
      row[i] = v;
    }
    rows.push(row);
  }
  return rows;
}

/** The first worksheet of an .xlsx buffer as objects keyed by the header row. */
export function readXlsx(buf) {
  const files = unzip(buf);
  const strings = files['xl/sharedStrings.xml'] ? sharedStrings(files['xl/sharedStrings.xml'].toString('utf8')) : [];
  const sheetName = Object.keys(files).filter(n => /^xl\/worksheets\/sheet\d+\.xml$/.test(n))
    .sort((a, b) => Number(a.match(/(\d+)\.xml$/)[1]) - Number(b.match(/(\d+)\.xml$/)[1]))[0];
  if (!sheetName) throw new Error('no worksheet in the file');
  const rows = sheetRows(files[sheetName].toString('utf8'), strings);
  const head = (rows[0] || []).map(h => (h == null ? '' : String(h).trim()));
  return rows.slice(1).filter(r => r.some(v => v != null && v !== '')).map(r => {
    const o = {};
    head.forEach((h, i) => { if (h) o[h] = r[i] ?? null; });
    return o;
  });
}
