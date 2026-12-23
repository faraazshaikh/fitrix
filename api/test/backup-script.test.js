/* contrib/vps/backup.sh (audit 2026-12-23, H6): a file that changes while it is read must not cost
   the night's backup, and nothing unencrypted is ever left behind. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'contrib', 'vps', 'backup.sh');
const REAL_TAR = spawnSync('sh', ['-c', 'command -v tar'], { encoding: 'utf8' }).stdout.trim();
const skip = process.platform !== 'linux' || !REAL_TAR || !fs.existsSync(SCRIPT);

function setup(t, { tarExit = null, age = null } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const app = path.join(dir, 'app'), out = path.join(dir, 'out'), bin = path.join(dir, 'bin');
  for (const d of [path.join(app, 'data', 'diary'), out, bin]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(app, 'data', 'db.json'), '{"users":[]}');
  fs.writeFileSync(path.join(app, 'data', 'diary', 'u.json'), '{}');
  const stub = (name, body) => fs.writeFileSync(path.join(bin, name), '#!/bin/sh\n' + body, { mode: 0o755 });
  // The real tar, then the exit code it gives when a file changed (1) or something broke (2).
  if (tarExit != null) stub('tar', `"${REAL_TAR}" "$@"; rc=$?; case "$1" in c*) exit ${tarExit};; esac; exit $rc\n`);
  const recipient = path.join(dir, 'recipient.txt');
  if (age != null) { fs.writeFileSync(recipient, 'age1test'); stub('age', age); }
  const run = () => spawnSync('sh', [SCRIPT], { encoding: 'utf8', env: { ...process.env, PATH: bin + ':' + process.env.PATH, FITRIX_APP: app, FITRIX_BACKUPS: out, FITRIX_RECIPIENT: recipient } });
  return { run, app, out, files: () => fs.readdirSync(out).sort() };
}
const AGE_OK = 'while [ $# -gt 1 ]; do [ "$1" = -o ] && o=$2; shift; done; cat "$1" > "$o"\n';

test('a file that changed while tar read it: the backup is still made', { skip }, t => {
  const b = setup(t, { tarExit: 1, age: AGE_OK });
  const r = b.run();
  assert.equal(r.status, 0, r.stderr);
  assert.equal(b.files().length, 1); assert.match(b.files()[0], /^fitrix-data-\d{8}\.tgz\.age$/);
});

test('tar really failing: a loud error, last night\'s archive untouched, nothing plain left', { skip }, t => {
  const b = setup(t, { tarExit: 2, age: AGE_OK });
  fs.writeFileSync(path.join(b.out, 'fitrix-data-20200101.tgz.age'), 'old');
  const r = b.run();
  assert.notEqual(r.status, 0); assert.match(r.stderr, /backup/i);
  assert.deepEqual(b.files(), ['fitrix-data-20200101.tgz.age']);
});

test('encryption failing: an error, and no unencrypted archive or half file left', { skip }, t => {
  const b = setup(t, { age: 'exit 1\n' });
  assert.notEqual(b.run().status, 0);
  assert.deepEqual(b.files(), []);
});

test('a plain temporary archive an earlier crash left is removed', { skip }, t => {
  const b = setup(t, { age: AGE_OK });
  fs.writeFileSync(path.join(b.out, '.fitrix-data-20260101.tmp'), 'plain');
  assert.equal(b.run().status, 0);
  assert.ok(!b.files().some(f => f.startsWith('.')));
});

test('an archive without db.json is not called a backup', { skip }, t => {
  const b = setup(t, { age: AGE_OK });
  fs.rmSync(path.join(b.app, 'data', 'db.json'));
  assert.notEqual(b.run().status, 0);
  assert.deepEqual(b.files(), []);
});
