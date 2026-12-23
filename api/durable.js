// Writes that survive a power cut or a host reset, not only a killed process.
//
// Every file the API keeps is written to a temporary name and renamed over the real one, so a
// crash never leaves half a file. But without an fsync the rename and the bytes sit in the page
// cache: the 200 (and the revision it names) went out first, and a reset in the next seconds
// brought the previous file back — or, on filesystems without ext4's rename heuristic, an empty
// one. The device that had been told "saved" then took the older copy and deleted the workout
// locally too (QA 2026-10-06, on a host known to hard-reset). So the bytes are flushed before the
// rename, and the directory after it. A few milliseconds per write.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

/** fsync of a directory, so a rename inside it is on disk. Best effort: some filesystems refuse. */
export function syncDir(dir) {
  let fd = null;
  try { fd = fs.openSync(dir, 'r'); fs.fsyncSync(fd); }
  catch { /* a filesystem that cannot fsync a directory */ }
  finally { if (fd != null) try { fs.closeSync(fd); } catch { /* closed */ } }
}

/** fsync of a file that is already written (an upload streamed to disk). */
export function syncFile(file) {
  const fd = fs.openSync(file, 'r+');
  try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
}

/** `content` at `file`, durably: temporary file, fsync, rename, fsync of the directory. */
export function atomicWrite(file, content, mode) {
  const tmp = file + '.tmp';
  const fd = fs.openSync(tmp, 'w', mode);
  try {
    fs.writeFileSync(fd, content);
    fs.fsyncSync(fd);
  } finally { fs.closeSync(fd); }
  if (mode != null) { try { fs.chmodSync(tmp, mode); } catch { /* a host filesystem that refuses chmod */ } }
  fs.renameSync(tmp, file);
  syncDir(path.dirname(file));
}

/** A kept file that is there but cannot be read, and has no copy that can. `code` is 'damaged'. */
export class DamagedFileError extends Error {
  constructor(file, why) { super(`${path.basename(file)} cannot be read (${why})`); this.code = 'damaged'; }
}

const parseObject = text => { const v = JSON.parse(text); if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('not an object'); return v; };

/**
 * A JSON object kept with saveJson, or null when there is none yet. A damaged file is never read as
 * an empty one, because the next save would then wipe what it holds (as server.js loadDb): it is
 * copied aside once, the copy of the last save (`.bak`) is used, and without one this throws.
 */
export function loadJson(file) {
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); }
  catch (e) { if (e.code === 'ENOENT') return null; throw e; }
  try { return parseObject(raw); } catch (err) {
    // Named after its content, so reading the same damaged file again does not pile up copies.
    const aside = `${file}.unreadable-${crypto.createHash('sha256').update(raw).digest('hex').slice(0, 12)}`;
    if (!fs.existsSync(aside)) {
      try { fs.copyFileSync(file, aside); } catch { /* the original stays where it is anyway */ }
      console.error(`${path.basename(file)} cannot be read (${err.message}); kept a copy as ${path.basename(aside)}`);
    }
    try { return parseObject(fs.readFileSync(file + '.bak', 'utf8')); }
    catch { throw new DamagedFileError(file, err.message); }
  }
}

/** `value` at `file`, durably, and a second copy beside it for loadJson to fall back on. */
export function saveJson(file, value) {
  const text = JSON.stringify(value);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  atomicWrite(file, text);
  try { atomicWrite(file + '.bak', text); }
  catch (e) { console.error(`${path.basename(file)}.bak could not be written`, e.message); }
}

/** Removes a file kept with saveJson and every copy of it. True when the file itself was there. */
export function removeJson(file) {
  const dir = path.dirname(file), name = path.basename(file);
  let had = false, names = [];
  try { names = fs.readdirSync(dir); } catch { return false; }
  for (const n of names) {
    if (n !== name && n !== name + '.bak' && n !== name + '.tmp' && n !== name + '.bak.tmp' && !n.startsWith(name + '.unreadable-')) continue;
    fs.unlinkSync(path.join(dir, n));
    if (n === name) had = true;
  }
  return had;
}
