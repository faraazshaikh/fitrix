/* The VPS files that no server test loads: the visitor's address reaches the API (audit M11), and an
 * update removes the images it replaced and nothing else (M13). */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '../..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('M11: the VPS nginx writes the real address over whatever was sent, and the web container hands it on', () => {
  assert.match(read('contrib/vps/nginx-fitrix.conf'), /proxy_set_header X-Forwarded-For \$remote_addr;/);
  assert.match(read('contrib/vps/docker-compose.vps.yml'), /CF_CONNECTING_IP=\$\$http_x_forwarded_for/);
  assert.match(read('contrib/vps/docker-compose.vps.yml'), /"127\.0\.0\.1:/, 'nothing but that nginx can reach the port');
  assert.match(read('web/nginx.conf.template'), /proxy_set_header CF-Connecting-IP "\$\{CF_CONNECTING_IP\}";/);
});

test('M13: after a healthy update the replaced images go; an unchanged one, and other apps, stay', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vps-'));
  try {
    const bin = path.join(dir, 'bin'), app = path.join(dir, 'app');
    fs.mkdirSync(bin); fs.mkdirSync(app);
    const put = (n, body) => fs.writeFileSync(path.join(bin, n), '#!/bin/bash\n' + body, { mode: 0o755 });
    put('docker', `echo "$*" >> ${dir}/calls
case "$*" in
  "image inspect"*) if [ -f ${dir}/built ]; then printf 'sha256:api2\\nsha256:web1\\n'; else printf 'sha256:api1\\nsha256:web1\\n'; fi ;;
  compose*) touch ${dir}/built ;;
esac`);
    put('git', `case "$*" in "rev-parse HEAD") echo old ;; "rev-parse origin/main") echo new ;; esac`);
    put('curl', `echo '{"ok":true}'`);
    const r = spawnSync('bash', [path.join(ROOT, 'contrib/vps/auto-update.sh')], { encoding: 'utf8', env: { ...process.env, PATH: bin + ':' + process.env.PATH, FITRIX_APP: app, FITRIX_STATE: path.join(dir, 'state'), FITRIX_LOG: path.join(dir, 'log') } });
    assert.equal(r.status, 0, r.stderr);
    const calls = fs.readFileSync(path.join(dir, 'calls'), 'utf8');
    assert.deepEqual(calls.match(/image rm .*/g), ['image rm sha256:api1']);
    assert.doesNotMatch(calls, /image prune|system prune|volume/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
