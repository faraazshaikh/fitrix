import { describe, expect, it } from 'vitest'
import { dailyFromHub, firstFullDay, mergeDaily, monthSummary, readSince } from './health-daily.js'

const at = (day, h = 12, m = 0) => new Date(day + 'T00:00:00').setHours(h, m, 0, 0)
const MIN = 60000

describe('dailyFromHub steps', () => {
  it('takes one app per day, the one with the most, and never adds two apps together', () => {
    const raw = { steps: [
      [at('2026-11-10', 8), at('2026-11-10', 9), 3000, 0],
      [at('2026-11-10', 10), at('2026-11-10', 11), 4200, 0],
      [at('2026-11-10', 9), at('2026-11-10', 12), 6100, 1],
    ] }
    expect(dailyFromHub(raw)['2026-11-10'].steps).toBe(7200)
  })

  it('counts a record on the day it starts and drops absurd ones', () => {
    const raw = { steps: [
      [at('2026-11-10', 23, 50), at('2026-11-11', 0, 10), 500, 0],
      [at('2026-11-11', 9), at('2026-11-11', 10), 9_999_999, 0],
      [at('2026-11-11', 9), at('2026-11-11', 10), -5, 0],
    ] }
    const out = dailyFromHub(raw)
    expect(out['2026-11-10'].steps).toBe(500)
    expect(out['2026-11-11']).toBeUndefined()
  })
})

describe('dailyFromHub calories', () => {
  it('takes one app per day, the one with the most, and never adds two apps together', () => {
    const raw = { cal: [
      [at('2026-11-10', 8), at('2026-11-10', 9), 120.4, 0],
      [at('2026-11-10', 10), at('2026-11-10', 11), 200, 0],
      [at('2026-11-10', 9), at('2026-11-10', 12), 280, 1],
    ] }
    expect(dailyFromHub(raw)['2026-11-10'].cal).toBe(320)
  })

  it('counts a record on the day it starts and drops absurd ones', () => {
    const raw = { cal: [
      [at('2026-11-10', 23, 50), at('2026-11-11', 0, 10), 40, 0],
      [at('2026-11-11', 9), at('2026-11-11', 10), 9_999_999, 0],
      [at('2026-11-11', 9), at('2026-11-11', 10), -5, 0],
    ] }
    const out = dailyFromHub(raw)
    expect(out['2026-11-10'].cal).toBe(40)
    expect(out['2026-11-11']).toBeUndefined()
  })
})

describe('dailyFromHub sleep', () => {
  it('belongs to the wake-up day and counts only the time asleep', () => {
    const s = at('2026-11-09', 23), e = at('2026-11-10', 7)
    const raw = { sleep: [{ s, e, o: 0, st: [
      [s, s + 30 * MIN, 1],              // awake
      [s + 30 * MIN, s + 270 * MIN, 4],  // light, 240 min
      [s + 270 * MIN, s + 390 * MIN, 5], // deep, 120 min
      [s + 390 * MIN, e, 6],             // REM, 90 min
    ] }] }
    const out = dailyFromHub(raw)
    expect(out['2026-11-10'].sleep).toBe(450)
    expect(out['2026-11-09']).toBeUndefined()
  })

  it('without stages takes the whole session, and with two apps the longest', () => {
    const s = at('2026-11-09', 23), e = at('2026-11-10', 6)
    const raw = { sleep: [
      { s, e, o: 0, st: [] },
      { s: s + 30 * MIN, e, o: 1, st: [] },
    ] }
    expect(dailyFromHub(raw)['2026-11-10'].sleep).toBe(420)
  })

  it('ignores a session that is longer than a day could hold', () => {
    const raw = { sleep: [{ s: at('2026-11-08', 1), e: at('2026-11-10', 1), o: 0, st: [] }] }
    expect(dailyFromHub(raw)).toEqual({})
  })
})

describe('dailyFromHub resting heart rate', () => {
  it('takes the last reading of the app with the most, within a plausible range', () => {
    const raw = { rhr: [
      [at('2026-11-10', 6), 58, 0],
      [at('2026-11-10', 18), 61, 0],
      [at('2026-11-10', 12), 99, 1],
      [at('2026-11-10', 13), 5, 0],
    ] }
    expect(dailyFromHub(raw)['2026-11-10'].rhr).toBe(61)
  })
})

describe('dailyFromHub resting heart rate estimate', () => {
  // 40 readings across the day: 30 awake at 80 to 100, 10 asleep at 52 to 56 (the lowest 5 percent are 52).
  const day = '2026-11-10'
  const readings = (origin = 0) => [
    ...Array.from({ length: 30 }, (_, i) => [at(day, 8) + i * 10 * MIN, 80 + (i % 21), origin]),
    ...Array.from({ length: 10 }, (_, i) => [at(day, 2) + i * 10 * MIN, 52 + (i % 5), origin]),
  ]

  it('takes the lowest 5 percent of the day when no app saves a resting value, and says it is an estimate', () => {
    const out = dailyFromHub({ hr: readings() })
    expect(out[day].rhr).toBe(52)
    expect(out[day].rhrEst).toBe(true)
  })

  it('never replaces a resting value an app saved', () => {
    const out = dailyFromHub({ hr: readings(), rhr: [[at(day, 7), 61, 1]] })
    expect(out[day].rhr).toBe(61)
    expect(out[day].rhrEst).toBeUndefined()
  })

  it('needs enough readings, and ignores implausible ones', () => {
    expect(dailyFromHub({ hr: readings().slice(0, 10) })[day]).toBeUndefined()
    const junk = Array.from({ length: 30 }, (_, i) => [at(day, 8) + i * MIN, i % 2 ? 3 : 400, 0])
    expect(dailyFromHub({ hr: junk })).toEqual({})
  })

  it('uses one app, the one with the most readings', () => {
    const other = Array.from({ length: 25 }, (_, i) => [at(day, 9) + i * MIN, 40, 1])
    expect(dailyFromHub({ hr: [...readings(0), ...other] })[day].rhr).toBe(52)
  })

  it('leaves out days before fromDay', () => {
    expect(dailyFromHub({ hr: readings() }, { fromDay: '2026-11-11' })).toEqual({})
  })

  it('marks the month an estimate when any day was', () => {
    const daily = { '2026-11-01': { rhr: 60 }, '2026-11-02': { rhr: 54, rhrEst: true } }
    expect(monthSummary(daily, 2026, 10)).toMatchObject({ rhr: 57, rhrEst: true })
    expect(monthSummary({ '2026-11-01': { rhr: 60 } }, 2026, 10).rhrEst).toBe(false)
  })
})

describe('dailyFromHub window and bad input', () => {
  it('leaves out days before fromDay', () => {
    const raw = { steps: [[at('2026-11-08'), at('2026-11-08', 13), 100, 0], [at('2026-11-09'), at('2026-11-09', 13), 200, 0]] }
    expect(Object.keys(dailyFromHub(raw, { fromDay: '2026-11-09' }))).toEqual(['2026-11-09'])
  })

  it('survives nothing, junk and missing parts', () => {
    expect(dailyFromHub(null)).toEqual({})
    expect(dailyFromHub({ steps: 'x', sleep: [null, 3], rhr: [[]] })).toEqual({})
  })

  it('reads from half a day before the first whole day', () => {
    expect(readSince('2026-11-09')).toBe(new Date('2026-11-09T00:00:00').getTime() - 12 * 3600e3)
    expect(firstFullDay(new Date('2026-11-14T10:00:00').getTime(), 2)).toBe('2026-11-12')
  })
})

describe('mergeDaily and monthSummary', () => {
  const now = new Date('2026-11-14T10:00:00').getTime()

  it('replaces a day that was read again, keeps the older ones and drops the very old', () => {
    const kept = { '2026-11-12': { steps: 100 }, '2026-11-13': { steps: 200 }, '2026-06-01': { steps: 5 } }
    const out = mergeDaily(kept, { '2026-11-13': { steps: 900, rhr: 60 } }, { now, keep: 90 })
    expect(out).toEqual({ '2026-11-12': { steps: 100 }, '2026-11-13': { steps: 900, rhr: 60 } })
  })

  it('averages the days that have each number', () => {
    const daily = {
      '2026-11-01': { steps: 6000, sleep: 420 },
      '2026-11-02': { steps: 8000, sleep: 480, rhr: 60 },
      '2026-11-03': { rhr: 64 },
      '2026-10-31': { steps: 99999 },
    }
    expect(monthSummary(daily, 2026, 10)).toEqual({ steps: 7000, sleep: 450, rhr: 62, rhrEst: false, days: 3 })
    expect(monthSummary(daily, 2026, 8)).toEqual({ steps: null, sleep: null, rhr: null, rhrEst: false, days: 0 })
  })
})

describe('weeklyFromDaily', () => {
  it('averages each number over the days that have it, Monday to Sunday', async () => {
    const { weeklyFromDaily } = await import('./health-daily.js')
    const w = weeklyFromDaily({
      '2026-12-07': { steps: 8000, sleep: 420, rhr: 60, cal: 400 },   // Monday
      '2026-12-08': { steps: 6000, sleep: 360 },
      '2026-12-13': { steps: 10000, rhr: 62, rhrEst: true },           // Sunday, same week
      '2026-12-14': { steps: 5000 },                                    // next Monday
      'junk': { steps: 1 }, '2026-12-09': null, '2026-12-10': { steps: -5, sleep: 'x' },
    })
    expect(Object.keys(w).sort()).toEqual(['2026-12-07', '2026-12-14'])
    expect(w['2026-12-07']).toEqual({ steps: 8000, sleep: 390, rhr: 61, cal: 400, rhrEst: true, days: { steps: 3, sleep: 2, rhr: 2, cal: 1 } })
    expect(w['2026-12-14']).toEqual({ steps: 5000, days: { steps: 1 } })
  })

  it('nothing kept, nothing to send', async () => {
    const { weeklyFromDaily } = await import('./health-daily.js')
    expect(weeklyFromDaily({})).toEqual({})
    expect(weeklyFromDaily(null)).toEqual({})
    // Today's steps so far would pull the average down; last night's sleep is whole.
    const days = { '2026-12-21': { steps: 9000 }, '2026-12-22': { steps: 7000 }, '2026-12-23': { steps: 100, cal: 5, sleep: 420 } }
    expect(weeklyFromDaily(days, '2026-12-23')).toEqual({ '2026-12-21': { steps: 8000, sleep: 420, days: { steps: 2, sleep: 1 } } })
    expect(weeklyFromDaily(days)['2026-12-21'].steps).toBe(5367)
  })
})

describe('v1.9.0: reading in windows, and the new numbers', () => {
  const at = (day, hour, min = 0) => new Date(day + 'T00:00:00').setHours(hour, min, 0, 0)

  it('splits a read into week windows that overlap a day, the last open to now', async () => {
    const { readWindows, WINDOW_MS, WINDOW_OVERLAP_MS } = await import('./health-daily.js')
    const since = at('2026-09-01', 0), now = since + 20 * 86400e3
    const w = readWindows(since, now)
    expect(w.length).toBe(3)
    expect(w[0]).toEqual([since, since + WINDOW_MS])
    expect(w[1]).toEqual([since + WINDOW_MS - WINDOW_OVERLAP_MS, since + 2 * WINDOW_MS])
    expect(w[2][1]).toBe(null)
    // Every moment from since to now is inside a window.
    for (let t = since; t <= now; t += 3600e3) expect(w.some(([a, b]) => t >= a && (b == null || t <= b))).toBe(true)
    expect(readWindows(since, since + 3600e3)).toEqual([[since, null]])
  })

  it('combines windows: one list of apps, a record read twice kept once, limits gathered', async () => {
    const { combineReads, dailyFromHub } = await import('./health-daily.js')
    const a = { origins: ['com.xiaomi.wearable'], steps: [[at('2026-10-10', 8), at('2026-10-10', 9), 3000, 0]], sleep: [{ s: at('2026-10-09', 23), e: at('2026-10-10', 7), o: 0, st: [] }], truncated: [] }
    // The second window numbers the apps its own way and repeats the night across its edge.
    const b = { origins: ['com.google.android.apps.fitness', 'com.xiaomi.wearable'], steps: [[at('2026-10-10', 8), at('2026-10-10', 9), 3000, 1], [at('2026-10-11', 8), at('2026-10-11', 9), 500, 0]], sleep: [{ s: at('2026-10-09', 23), e: at('2026-10-10', 7), o: 1, st: [] }], truncated: ['hr'] }
    const c = combineReads([a, b])
    expect(c.origins).toEqual(['com.xiaomi.wearable', 'com.google.android.apps.fitness'])
    expect(c.steps.length).toBe(2)
    expect(c.sleep.length).toBe(1)
    expect(c.truncated).toEqual(['hr'])
    const d = dailyFromHub(c, { fromDay: '2026-10-10' })
    expect(d['2026-10-10'].steps).toBe(3000)
    expect(d['2026-10-10'].sleep).toBe(480)
  })

  it('distance, other apps\' workouts (never our own) and blood oxygen per day', async () => {
    const { dailyFromHub } = await import('./health-daily.js')
    const raw = {
      origins: ['com.xiaomi.wearable', 'ch.duartesantos.opengym', 'ch.duartesantos.opengym.test'],
      dist: [[at('2026-10-10', 8), at('2026-10-10', 9), 2500, 0], [at('2026-10-10', 18), at('2026-10-10', 19), 1500, 0], [at('2026-10-10', 9), at('2026-10-10', 10), 999999, 0]],
      ex: [[at('2026-10-10', 7), at('2026-10-10', 7, 30), 79, 0], [at('2026-10-10', 17), at('2026-10-10', 18), 80, 1], [at('2026-10-10', 19), at('2026-10-10', 20), 80, 2]],
      spo2: [[at('2026-10-10', 2), 96, 0], [at('2026-10-10', 3), 98, 0], [at('2026-10-10', 4), 40, 0]],
    }
    const d = dailyFromHub(raw, { fromDay: '2026-10-10' })['2026-10-10']
    expect(d.dist).toBe(4000)
    expect(d.ex).toBe(30)
    expect(d.exN).toBe(1)
    expect(d.spo2).toBe(97)
  })

  it('weekly: workouts are the week\'s totals, the rest are averages a day', async () => {
    const { weeklyFromDaily } = await import('./health-daily.js')
    const w = weeklyFromDaily({
      '2026-12-07': { dist: 4000, ex: 30, exN: 1, spo2: 96 },
      '2026-12-09': { dist: 6000, ex: 45, exN: 2, spo2: 98 },
    })['2026-12-07']
    expect(w).toEqual({ dist: 5000, ex: 75, exN: 3, spo2: 97, days: { dist: 2, ex: 2, spo2: 2 } })
  })
})
