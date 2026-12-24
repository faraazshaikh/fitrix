// Every file the built service worker fetches at install is really there. The worker takes a build
// whole or not at all (public/sw.js), so one name without a file would keep every update off every
// device (found on the live server on 24 Dec 2026: a chunk the build had listed and then dropped).
//   node scripts/check-sw-list.mjs [dist ...]
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/** The names on a built worker's list with no file behind them. Throws when there is no list. */
export function missingFiles(dir) {
  const m = /const LAZY = (".*")/.exec(readFileSync(join(dir, 'sw.js'), 'utf8'))
  const list = m ? JSON.parse(JSON.parse(m[1])) : null
  if (!Array.isArray(list) || !list.length) throw new Error(dir + '/sw.js has no list of files: was it built?')
  return list.filter(u => !existsSync(join(dir, u)))
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split(/[\\/]/).pop())) {
  let bad = 0
  for (const dir of process.argv.slice(2).length ? process.argv.slice(2) : ['dist']) {
    const gone = missingFiles(dir)
    if (gone.length) { bad = 1; console.error(dir + ': on the service worker\'s list but not built:\n  ' + gone.join('\n  ')) } else console.log(dir + ': every file on the service worker\'s list is there')
  }
  process.exit(bad)
}
