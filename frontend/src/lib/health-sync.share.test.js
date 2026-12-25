import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The "Keep weekly averages on my Fitrix server" switch: what it sends, when, and what off removes. The native plugin and the app's data directory are played in memory, as in
// health-sync.read.test.js.
const h = vi.hoisted(() => {
  vi.stubEnv('VITE_MOBILE', '1')
  return { files: new Map(), calls: [], platform: 'android', read: { steps: true, sleep: true, restingHeartRate: true, heartRate: true, calories: true }, raw: { steps: [], sleep: [], rhr: [] }, fail: null }
})

vi.mock('@capacitor/filesystem', () => ({
  Directory: { Data: 'DATA' },
  Encoding: { UTF8: 'utf8' },
  Filesystem: {
    readFile: async ({ path }) => {
      if (!h.files.has(path)) throw new Error('File does not exist')
      return { data: h.files.get(path) }
    },
    writeFile: async ({ path, data }) => { h.files.set(path, data) },
  },
}))
const srv = vi.hoisted(() => ({ calls: [], fail: null }))
vi.mock('./api.js', () => ({
  api: async (path, opts) => {
    srv.calls.push([path, opts && opts.body ? JSON.parse(opts.body) : null])
    if (srv.fail) throw Object.assign(new Error('down'), { code: srv.fail })
    return { ok: true }
  },
}))
vi.mock('@capacitor/app', () => ({ App: { addListener: () => ({ remove() {} }) } }))
vi.mock('@capacitor/core', () => ({
  Capacitor: { getPlatform: () => h.platform },
  registerPlugin: () => ({
    status: async () => ({ status: 'available', granted: false, read: { ...h.read } }),
    requestPermissions: async arg => { h.calls.push(['request', arg]); return { granted: false, read: { ...h.read } } },
    readDaily: async arg => {
      h.calls.push(['readDaily', arg])
      if (h.fail) throw Object.assign(new Error('no'), { code: h.fail })
      return { origins: ['com.xiaomi.wearable'], ...h.raw }
    },
    write: async () => {}, remove: async () => {}, openSettings: async () => {}, setEnabled: async () => {},
  }),
}))

// 20:00 on the 15th, on the machine's clock, so the fixture days hold in any time zone.
const NOW = new Date(2026, 9, 15, 20, 0, 0).getTime()
const at = (day, hour) => new Date(day + 'T00:00:00').setHours(hour, 0, 0, 0)
const reads = () => h.calls.filter(c => c[0] === 'readDaily')
const file = () => JSON.parse(h.files.get('opengym-health.json') || 'null')

let hs
const getState = () => ({ unit: 'kg', workouts: [], bodyweight: [] })
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  vi.resetModules()
  h.files.clear(); h.calls = []; h.platform = 'android'; h.read = { steps: true, sleep: true, restingHeartRate: true, heartRate: true, calories: true }; h.fail = null
  h.raw = {
    steps: [[at('2026-10-15', 8), at('2026-10-15', 9), 4200, 0], [at('2026-10-14', 8), at('2026-10-14', 20), 9100, 0]],
    sleep: [{ s: at('2026-10-14', 23), e: at('2026-10-15', 7), o: 0, st: [] }],
    rhr: [[at('2026-10-15', 6), 59, 0]],
  }
  srv.calls = []; srv.fail = null
  hs = await import('./health-sync.js')
})
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

describe('weekly averages on my server', () => {
  it('sends nothing while the switch is off, even after a read', async () => {
    await hs.enableRead('daily', getState)
    expect(srv.calls).toEqual([])
  })

  it('on: sends only weekly averages keyed by Monday, never the days', async () => {
    await hs.enableRead('daily', getState)
    const out = await hs.setShareWeekly(true, getState)
    expect(out.shareWeekly).toBe(true)
    expect(out.shareError).toBe(null)
    const sent = srv.calls.filter(c => c[0] === '/api/diary/health')
    expect(sent.length).toBeGreaterThan(0)
    const weeks = sent[sent.length - 1][1].weeks
    // 14 and 15 October 2026 are a Wednesday and a Thursday: the week of Monday the 12th.
    expect(Object.keys(weeks)).toEqual(['2026-10-12'])
    // The 15th is today and not over: its 4,200 steps so far would pull the average down.
    expect(weeks['2026-10-12'].steps).toBe(9100)
    expect(weeks['2026-10-12'].days.steps).toBe(1)
    expect(JSON.stringify(sent)).not.toContain('2026-10-14"')
  })

  it('cannot be switched on without the daily read', async () => {
    const out = await hs.setShareWeekly(true, getState)
    expect(out.shareWeekly).toBe(false)
    expect(srv.calls).toEqual([])
  })

  it('a server it cannot reach is said, and the switch stays on to try again', async () => {
    await hs.enableRead('daily', getState)
    srv.fail = 'offline'
    const out = await hs.setShareWeekly(true, getState)
    expect(out.shareWeekly).toBe(true)
    expect(out.shareError).toBe('offline')
  })

  it('off removes the copy on the server; if that fails it stays on and says so', async () => {
    await hs.enableRead('daily', getState)
    await hs.setShareWeekly(true, getState)
    srv.fail = 'offline'
    let out = await hs.setShareWeekly(false, getState)
    expect(out.shareWeekly).toBe(true)
    expect(out.shareError).toBe('offline')
    srv.fail = null
    out = await hs.setShareWeekly(false, getState)
    expect(out.shareWeekly).toBe(false)
    expect(srv.calls.some(c => c[0] === '/api/diary/health/clear')).toBe(true)
  })

  it('turning the daily read off also turns sharing off and removes the server copy', async () => {
    await hs.enableRead('daily', getState)
    await hs.setShareWeekly(true, getState)
    const out = await hs.disableRead('daily')
    expect(out.shareWeekly).toBe(false)
    expect(srv.calls.filter(c => c[0] === '/api/diary/health/clear').length).toBe(1)
  })
})
