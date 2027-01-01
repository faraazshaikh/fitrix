import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The daily numbers (steps, sleep, resting heart rate) read back from Health Connect for the
// calendar. The native plugin and the app's data directory are played in memory, as in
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
vi.mock('@capacitor/app', () => ({ App: { addListener: () => ({ remove() {} }) } }))
vi.mock('@capacitor/core', () => ({
  Capacitor: { getPlatform: () => h.platform },
  registerPlugin: () => ({
    status: async () => ({ status: 'available', granted: false, read: { ...h.read }, ...(h.v2 ? { daily: 2, history: true } : {}) }),
    requestPermissions: async arg => { h.calls.push(['request', arg]); return { granted: false, read: { ...h.read, ...(h.v2 ? { history: h.grantHistory !== false } : {}) } } },
    readDaily: async arg => {
      h.calls.push(['readDaily', arg])
      if (h.failOnce) { h.failOnce = false; throw Object.assign(new Error('busy'), { code: 'failed' }) }
      if (h.fail) throw Object.assign(new Error('no'), { code: h.fail })
      if (h.v2) return { origins: ['com.xiaomi.wearable'], ...h.raw, truncated: h.cut || [] }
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
  h.files.clear(); h.calls = []; h.platform = 'android'; h.read = { steps: true, sleep: true, restingHeartRate: true, heartRate: true, calories: true }; h.fail = null; h.v2 = false; h.cut = null; h.grantHistory = true
  h.raw = {
    steps: [[at('2026-10-15', 8), at('2026-10-15', 9), 4200, 0], [at('2026-10-14', 8), at('2026-10-14', 20), 9100, 0]],
    sleep: [{ s: at('2026-10-14', 23), e: at('2026-10-15', 7), o: 0, st: [] }],
    rhr: [[at('2026-10-15', 6), 59, 0]],
  }
  hs = await import('./health-sync.js')
})
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

describe('daily numbers', () => {
  it('asks for the three permissions, then keeps one entry per day in the health file', async () => {
    const r = await hs.enableRead('daily', getState)
    expect(r.ok).toBe(true)
    expect(h.calls[0]).toEqual(['request', { read: ['steps', 'sleep', 'restingHeartRate', 'heartRate', 'calories'], write: [] }])
    expect(reads()).toHaveLength(1)
    expect(file().daily).toEqual({
      '2026-10-15': { steps: 4200, sleep: 480, rhr: 59 },
      '2026-10-14': { steps: 9100 },
    })
  })

  it('estimates the resting heart rate from the readings when no app saves one', async () => {
    h.raw.rhr = []
    h.raw.hr = Array.from({ length: 30 }, (_, i) => [at('2026-10-15', 1) + i * 10 * 60000, 54 + (i % 30), 0])
    await hs.enableRead('daily', getState)
    expect(file().daily['2026-10-15']).toMatchObject({ rhr: 55, rhrEst: true })
  })

  it('first reads 30 days back, then from the day before the newest kept', async () => {
    await hs.enableRead('daily', getState)
    const first = reads()[0][1].since
    expect(first).toBeLessThanOrEqual(new Date(2026, 8, 15).getTime())
    await hs.readHealth(getState, { force: true, now: NOW + 3 * 60e3 })
    expect(reads()).toHaveLength(2)
    expect(reads()[1][1].since).toBe(new Date(2026, 9, 14).getTime() - 12 * 3600e3)
  })

  it('does not read again within a couple of minutes', async () => {
    await hs.enableRead('daily', getState)
    await hs.readHealth(getState, { force: true, now: NOW + 60e3 })
    expect(reads()).toHaveLength(1)
  })

  it('stays off when none of the permissions was granted', async () => {
    h.read = { steps: false, sleep: false, restingHeartRate: false, heartRate: false, calories: false }
    const r = await hs.enableRead('daily', getState)
    expect(r).toMatchObject({ ok: false, reason: 'denied' })
    expect(reads()).toHaveLength(0)
  })

  it('one permission is enough', async () => {
    h.read = { steps: true, sleep: false, restingHeartRate: false, calories: false }
    const r = await hs.enableRead('daily', getState)
    expect(r.ok).toBe(true)
  })

  it('is not offered on the iPhone', async () => {
    h.platform = 'ios'
    const r = await hs.enableRead('daily', getState)
    expect(r).toEqual({ ok: false, reason: 'unsupported' })
    expect(h.calls).toEqual([])
  })

  it('a withdrawn permission is remembered for Settings', async () => {
    await hs.enableRead('daily', getState)
    h.fail = 'permission'
    await hs.readHealth(getState, { force: true, now: NOW + 3 * 60e3 })
    expect(file().readError).toBe('permission')
  })

  it('turning it off clears the numbers and stops the reads', async () => {
    await hs.enableRead('daily', getState)
    await hs.disableRead('daily')
    expect(file().readDaily).toBe(false)
    expect(file().daily).toEqual({})
    await hs.readHealth(getState, { force: true, now: NOW + 3 * 60e3 })
    expect(reads()).toHaveLength(1)
  })
})

describe('what a band hands over late', () => {
  const day = (d, h1, h2, n) => [at(d, h1), at(d, h2), n, 0]
  const later = async ms => { vi.setSystemTime(Date.now() + ms); await hs.readHealth(getState, { force: true }) }
  it('sleep of a week ago that arrives today is read: everything again after twelve hours, only the last days in between', async () => {
    h.v2 = true; h.grantHistory = false; h.raw.sleep = []
    await hs.enableRead('daily', getState); expect(file().daily['2026-10-09']).toBeUndefined()
    h.raw.sleep = [{ s: at('2026-10-08', 23), e: at('2026-10-09', 6), o: 0, st: [] }]
    h.calls = []; await later(5 * 60e3)
    expect(Date.now() - Math.min(...reads().map(c => c[1].since))).toBeLessThan(4 * 86400e3)
    h.calls = []; await later(12 * 3600e3)
    expect(Date.now() - Math.min(...reads().map(c => c[1].since))).toBeGreaterThan(29 * 86400e3)
    expect(file().daily['2026-10-09'].sleep).toBe(420); expect(file().daily['2026-10-14'].steps).toBe(9100)
  })
  it('a week Health Connect does not answer for costs only that week, is said, and is read again', async () => {
    h.v2 = true; h.grantHistory = false; h.failOnce = true
    await hs.enableRead('daily', getState); expect(file().dailyFailed).toBe(true); expect(file().daily['2026-10-14'].steps).toBe(9100); expect(file().dailyAll).toBe(0)
    h.calls = []; await hs.readDailyNow(getState); expect(file().dailyFailed).toBe(false); expect(Date.now() - Math.min(...reads().map(c => c[1].since))).toBeGreaterThan(29 * 86400e3)
  })
  it('keeps a count of what came, for the settings screen: days and readings, no values', async () => {
    h.v2 = true; h.grantHistory = false; h.raw.hr = [[at('2026-10-14', 8), 61, 0], [at('2026-10-14', 9), 63, 0]]
    await hs.enableRead('daily', getState); const a = file().arrived
    expect(a.kinds.hr).toEqual({ n: 2, days: 1 }); expect(a.kinds.steps.days).toBe(2); expect(a.kinds.cal).toEqual({ n: 0, days: 0 }); expect(a.apps).toEqual(['com.xiaomi.wearable']); expect(JSON.stringify(a)).not.toContain('61')
  })
  it('heart rate allowed later: the whole month comes at once, not from yesterday', async () => {
    h.v2 = true; h.grantHistory = false; h.read.calories = false; h.raw.cal = []
    await hs.enableRead('daily', getState)
    h.read.calories = true; h.raw.cal = [day('2026-10-02', 8, 9, 300)]
    await hs.readDailyNow(getState); expect(file().daily['2026-10-02'].cal).toBe(300)
  })
})

describe('daily numbers on a v1.9.0 app (reading in windows)', () => {
  it('asks for the new numbers and the history too, then reads 90 days back in week windows', async () => {
    h.v2 = true
    await hs.enableRead('daily', getState)
    const ask = h.calls.find(c => c[0] === 'request')[1].read
    expect(ask).toEqual(expect.arrayContaining(['steps', 'distance', 'workouts', 'oxygen', 'history']))
    const r = reads()
    expect(r.length).toBeGreaterThanOrEqual(13)
    expect(r[r.length - 1][1].until).toBeUndefined()
    expect(r.slice(0, -1).every(c => c[1].until > c[1].since)).toBe(true)
    const first = Math.min(...r.map(c => c[1].since))
    expect(NOW - first).toBeGreaterThan(89 * 86400e3)
    // The same records came back in every window, and each day is still counted once.
    expect(file().daily['2026-10-14'].steps).toBe(9100)
  })

  it('without the history permission, 30 days as before', async () => {
    h.v2 = true; h.grantHistory = false
    await hs.enableRead('daily', getState)
    const first = Math.min(...reads().map(c => c[1].since))
    expect(NOW - first).toBeLessThan(32 * 86400e3)
  })

  it('a window that met a limit is said, not hidden', async () => {
    h.v2 = true; h.cut = ['hr']
    await hs.enableRead('daily', getState)
    expect(file().dailyCut).toEqual(['hr'])
  })

  it('an older app (no daily version) is asked only for what it knows, in one read', async () => {
    await hs.enableRead('daily', getState)
    const ask = h.calls.find(c => c[0] === 'request')[1].read
    expect(ask).toEqual(['steps', 'sleep', 'restingHeartRate', 'heartRate', 'calories'])
    expect(reads().length).toBe(1)
    expect(reads()[0][1].until).toBeUndefined()
  })
})
