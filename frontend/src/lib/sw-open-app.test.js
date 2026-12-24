/* Opening the app with public/sw.js in charge. 24 Dec 2026: a phone on a poor connection was handed
 * a new page whose code had not come along, while a whole build sat on it. The page now comes
 * together with its code, or this device's own build opens, and the server's page is never kept in
 * place of that build's. The real worker file, with a small network and cache around it. */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'
import { describe, expect, it } from 'vitest'

const source = readFileSync(fileURLToPath(new URL('../../public/sw.js', import.meta.url)), 'utf8').replace('__BUILD__', 'mine')
const AT = 'https://gym.example/app/'
const page = v => `<html><head><script type="module" crossorigin src="./assets/index-${v}.js"></script><link rel="stylesheet" href="./assets/index-${v}.css"><link rel="icon" href="icon-180.png"></head></html>`
const until = async (fn, what) => { for (let i = 0; i < 400; i++) { if (await fn()) return; await new Promise(r => setTimeout(r, 1)) } throw new Error('never: ' + what) }

function worker({ net }) {
  const all = new Map(), listeners = {}, timers = []
  const key = r => new URL(typeof r === 'string' ? r : r.url, AT + 'sw.js').href.split('?')[0]
  const open = async n => {
    if (!all.has(n)) all.set(n, new Map())
    const m = all.get(n)
    return { match: async r => m.get(key(r))?.clone(), put: async (r, res) => { m.set(key(r), res) }, keys: async () => [...m.keys()], add: async () => {} }
  }
  const caches = { open, keys: async () => [...all.keys()], delete: async n => all.delete(n), match: async r => { for (const n of all.keys()) { const hit = await (await open(n)).match(r); if (hit) return hit } } }
  const asked = []
  vm.runInNewContext(source, {
    self: { addEventListener: (t, f) => { listeners[t] = f }, skipWaiting() {}, clients: { claim: async () => {} }, registration: {} },
    caches, location: { origin: 'https://gym.example', href: AT + 'sw.js' }, URL, Response, console,
    fetch: r => { const u = key(r).slice(AT.length); asked.push(u); return net(u) },
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length }, clearTimeout: i => { if (timers[i - 1]) timers[i - 1].fn = null },
  })
  const have = async (name, files) => { const c = await open(name); for (const [u, body] of Object.entries(files)) await c.put(u, new Response(body)) }
  const go = (url = AT, mode = 'navigate') => {
    const e = { request: { url, method: 'GET', mode }, respondWith: p => { e.answer = p }, waitUntil: p => { e.rest = p } }
    listeners.fetch(e)
    return e
  }
  return { all, asked, have, go, timeUp: async () => { for (const t of timers) { const f = t.fn; t.fn = null; f?.() } }, text: async e => (await e.answer).text(), stored: n => [...(all.get(n)?.keys() || [])].map(u => u.slice(AT.length)) }
}
const MINE = 'opengym-rt-mine'
const own = { 'index.html': page('mine'), './assets/index-mine.js': 'code', './assets/index-mine.css': 'css' }
const ok = body => Promise.resolve(new Response(body, { status: 200 }))

describe('opening the app', () => {
  it('hands over the new page only once the code it names is on the device', async () => {
    let send
    const w = worker({ net: u => (u === '' ? ok(page('newer')) : u.endsWith('.js') ? new Promise(r => { send = () => r(new Response('new code')) }) : ok('new css')) })
    await w.have(MINE, own)
    const e = w.go()
    let done = false; e.answer.then(() => { done = true })
    await until(() => send, 'the code was asked for')
    await new Promise(r => setTimeout(r, 10)); expect(done).toBe(false)
    send()
    expect(await w.text(e)).toBe(page('newer'))
    expect(w.stored(MINE)).toEqual(expect.arrayContaining(['assets/index-newer.js', 'assets/index-newer.css']))
    expect(w.asked).not.toContain('icon-180.png')
  })

  it('never keeps the server\'s page in place of this build\'s, so offline opens a whole build', async () => {
    let up = true
    const w = worker({ net: u => (!up ? Promise.reject(new TypeError('offline')) : u === '' ? ok(page('newer')) : ok('x')) })
    await w.have('opengym-rt-before', { 'index.html': page('before') })
    await w.have(MINE, own)
    expect(await w.text(w.go())).toBe(page('newer'))
    up = false
    expect(await w.text(w.go())).toBe(page('mine'))
    expect(await w.text(w.go(AT + 'index.html'))).toBe(page('mine'))
    expect(w.stored(MINE)).not.toContain('')
  })

  it.each([
    ['the connection goes', () => Promise.reject(new TypeError('gone'))],
    ['its code is not there any more', () => Promise.resolve(new Response('no', { status: 404 }))],
  ])('opens this device\'s own build when %s before the code has come', async (_, code) => {
    const w = worker({ net: u => (u === '' ? ok(page('newer')) : code()) })
    await w.have(MINE, own)
    expect(await w.text(w.go())).toBe(page('mine'))
  })

  it('waits three seconds at most, and what was on its way is there the next time', async () => {
    let send
    const w = worker({ net: u => (u === '' ? ok(page('newer')) : u.endsWith('.js') && !send ? new Promise(r => { send = () => r(new Response('new code')) }) : ok('x')) })
    await w.have(MINE, own)
    const e = w.go()
    await until(() => send, 'the code was asked for')
    await w.timeUp()
    expect(await w.text(e)).toBe(page('mine'))
    send(); await e.rest
    expect(w.stored(MINE)).toContain('assets/index-newer.js')
    expect(await w.text(w.go())).toBe(page('newer'))
  })

  it.each([404, 502, 503])('a server that is away for a moment (%s) is no reason not to open', async status => {
    const w = worker({ net: () => Promise.resolve(new Response('Bad Gateway', { status })) })
    await w.have(MINE, own)
    expect(await w.text(w.go())).toBe(page('mine'))
  })

  it('a sign-in page in front of the server goes to the browser as it is', async () => {
    const w = worker({ net: () => Promise.resolve(new Response('sign in', { status: 401 })) })
    await w.have(MINE, own)
    expect(await w.text(w.go())).toBe('sign in')
    const r = worker({ net: () => Promise.resolve(Object.defineProperty(new Response(page('login')), 'redirected', { value: true })) })
    await r.have(MINE, own)
    expect(await r.text(r.go())).toBe(page('login'))
  })

  it('with nothing on the device yet, whatever the server says is shown', async () => {
    const w = worker({ net: u => (u === '' ? ok(page('newer')) : Promise.reject(new TypeError('gone'))) })
    expect(await w.text(w.go())).toBe(page('newer'))
    const down = worker({ net: () => Promise.resolve(new Response('Bad Gateway', { status: 502 })) })
    expect(await down.text(down.go())).toBe('Bad Gateway')
    const off = worker({ net: () => Promise.reject(new TypeError('gone')) })
    expect((await off.go().answer).type).toBe('error')
  })

  it('fonts come from the device like the rest of the build, and this build\'s files before an older one\'s', async () => {
    const w = worker({ net: () => ok('network') })
    await w.have('opengym-rt-before', { './manifest.json': 'before' })
    await w.have(MINE, { ...own, './assets/hanken-grotesk-latin-CgwZ0F_x.woff2': 'font', './manifest.json': 'mine' })
    expect(await w.text(w.go(AT + 'assets/hanken-grotesk-latin-CgwZ0F_x.woff2', 'cors'))).toBe('font')
    expect(w.asked).toEqual([])
    const off = worker({ net: () => Promise.reject(new TypeError('gone')) })
    await off.have('opengym-rt-before', { './manifest.json': 'before' })
    await off.have(MINE, { './manifest.json': 'mine' })
    expect(await off.text(off.go(AT + 'manifest.json', 'cors'))).toBe('mine')
  })
})
