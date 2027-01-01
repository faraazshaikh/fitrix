// @vitest-environment happy-dom
// The three screens (Dec 2026): one number or title, one button each, and what each says in the states
// a real day goes through.
import React, { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { DEF, useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { EXDB } from '../lib/exercises.js'
import { isoOf, todayISO } from '../lib/format.js'

const server = vi.hoisted(() => ({ day: null, err: null }))
vi.mock('../lib/api.js', () => ({ api: vi.fn(async path => { if (server.err) throw server.err; if (path.startsWith('/api/diary/day')) return server.day; throw new Error('unexpected ' + path) }), IS_ANDROID: false, DEMO: false }))
const phone = vi.hoisted(() => ({ daily: null }))
vi.mock('../components/DailyHealth.jsx', () => ({ useDailyHealth: () => phone.daily }))
import Today from './Today.jsx'
import { stepsText, usualSteps } from '../components/StepsLine.jsx'
import Train, { usualMinutes, weekDots } from './Train.jsx'
import Me, { photoNear, weightLine, whenText } from './Me.jsx'

let host, root, was, path
const today = todayISO()
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return isoOf(d) }
const Where = () => { path = useLocation().pathname; return null }
const show = async (el, S = {}, extra = {}) => {
  useStore.setState({ S: { ...JSON.parse(JSON.stringify(DEF)), ...S }, user: { id: 'u1', name: 'Ann' }, ready: true, ...extra })
  await act(async () => { root.render(<MemoryRouter><Where /><Routes><Route path="*" element={el} /></Routes></MemoryRouter>) })
  await act(async () => {})
}
const text = () => host.textContent
const button = label => [...host.querySelectorAll('button')].find(b => b.textContent.trim().startsWith(label))
const click = b => act(async () => b.click())
beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  was = useStore.getState(); localStorage.clear(); server.err = null; phone.daily = null
  server.day = { food: [], totals: { kcal: 1440, p: 88 }, water: 0, targets: { kcal: 2300, p: 140 }, targetsFrom: 'own' }
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host)
})
afterEach(() => { act(() => root.unmount()); host.remove(); useStore.setState({ S: was.S, user: was.user, config: was.config, ready: was.ready, sync: was.sync }); useUI.setState({ sheets: [] }) })
const wday = n => String(new Date(addDays(today, n) + 'T12:00:00').getDay())
const R = [{ id: 'r1', name: 'Upper body', ex: EXDB.slice(0, 2).map(e => ({ id: e.id, sets: 3, reps: 10 })) }]
const W = (d, over = {}) => ({ id: 'w' + d, d, name: 'Upper body', routineId: 'r1', routineIds: ['r1'], start: Date.parse(d + 'T10:00:00Z'), end: Date.parse(d + 'T10:50:00Z'), entries: [], ...over })

describe('Today', () => {
  it('is what is left to eat, the protein to go, and Add food', async () => {
    await show(<Today />)
    expect(host.querySelector('.calm-num').textContent).toBe('860')
    expect(text()).toContain('calories left'); expect(text()).toContain('52 g protein to go')
    expect(host.querySelectorAll('.calm-do')).toHaveLength(1)
    expect(host.querySelector('svg, .card')).toBeNull()
    await click(host.querySelector('.calm-open')); expect(path).toBe('/food')
  })
  it('steps: nothing where the phone reads none; else the count, a goal of your own, and no goal again', async () => {
    await show(<Today />); expect(text()).not.toContain('steps')
    phone.daily = { [today]: { steps: 6240 }, [addDays(today, -1)]: { steps: 9000 }, [addDays(today, -2)]: { steps: 8000 } }
    const sheet = async () => { const h = document.createElement('div'); document.body.appendChild(h); const r = createRoot(h); await act(async () => r.render(useUI.getState().sheets.at(-1).render(() => {}))); return [h, () => { act(() => r.unmount()); h.remove() }] }
    await show(<Today />); expect(text()).toContain('6,240 steps'); await click(button('6,240 steps'))
    let [h, done] = await sheet(); expect(h.textContent).toContain('about 8,500 a day'); expect(h.textContent).not.toContain('No goal')
    await click([...h.querySelectorAll('button')].find(b => b.textContent === 'Save')); done()
    expect(useStore.getState().S.stepGoal).toBe(8500); expect(text()).toContain('6,240 of 8,500 steps')
    await click(button('6,240 of')); [h, done] = await sheet(); await click([...h.querySelectorAll('button')].find(b => b.textContent.includes('No goal'))); done()
    expect(useStore.getState().S.stepGoal).toBeNull(); expect(host.querySelectorAll('.calm-do')).toHaveLength(1)
    expect(stepsText(9000, 9000)).toBe('9,000 steps, goal reached'); expect(stepsText(0, 9000)).toBe('0 of 9,000 steps'); expect(usualSteps({ [today]: { steps: 500 } }, today)).toBeNull(); expect(usualSteps({}, today)).toBeNull()
  })
  it('Talk to Coach only where there is one', async () => {
    await show(<Today />, {}, { config: {} }); expect(button('Talk to Coach')).toBeFalsy()
    await show(<Today />, {}, { config: { coach: { enabled: true } } }); await click(button('Talk to Coach')); expect(path).toBe('/coach')
  })
  it('shows the day this phone knows at once, and the server\'s as it comes', async () => {
    await show(<Today />); act(() => root.unmount()); root = createRoot(host)
    let send; const { api } = await import('../lib/api.js'); api.mockImplementationOnce(() => new Promise(r => { send = r }))
    await show(<Today />)
    expect(host.querySelector('.calm-num').textContent).toBe('860'); expect(host.querySelector('[role=status]')).toBeNull()
    await act(async () => send({ ...server.day, totals: { kcal: 1500, p: 88 } }))
    expect(host.querySelector('.calm-num').textContent).toBe('800')
  })
  it('a server that takes its time: the screen is usable meanwhile, and says so', async () => {
    vi.useFakeTimers()
    try {
      let send; const { api } = await import('../lib/api.js'); api.mockImplementationOnce(() => new Promise(r => { send = r }))
      await show(<Today />)
      expect(text()).not.toContain('Waiting')
      await act(async () => { vi.advanceTimersByTime(1500) })
      expect(text()).toContain('Waiting for your server.'); expect(host.querySelector('.calm-do').disabled).toBe(false)
      await act(async () => send(server.day))
      expect(host.querySelector('.calm-num').textContent).toBe('860'); expect(text()).not.toContain('Waiting')
    } finally { vi.useRealTimers() }
  })
  it('loads by itself once the server answers again', async () => {
    server.err = new Error('no network')
    await show(<Today />, {}, { sync: { status: 'ok', lastSynced: 1 } })
    expect(text()).toContain('No connection'); expect(host.querySelector('.calm-do').disabled).toBe(false)
    server.err = null
    await act(async () => { useStore.setState({ sync: { status: 'ok', lastSynced: 2 } }) }); await act(async () => {})
    expect(host.querySelector('.calm-num').textContent).toBe('860'); expect(text()).not.toContain('No connection')
  })
  // The bar on top (SyncBanner) already says there is no connection: one line about it, not two.
  it('adds no second line to the bar about the connection, unless that bar is switched off', async () => {
    await show(<Today />); act(() => root.unmount()); root = createRoot(host)
    server.err = new Error('no network')
    await show(<Today />, {}, { sync: { status: 'offline', offline: true } })
    expect(host.querySelector('.calm-num').textContent).toBe('860'); expect(host.querySelector('[role=status]')).toBeNull()
    await act(async () => { useStore.setState(s => ({ S: { ...s.S, connStatus: false } })) })
    expect(text()).toContain('No connection')
  })
  // 24 Dec 2026: "Could not load today" and a dead button, on a phone that could go on without.
  it.each([
    ['a phone that lost its pairing', { status: 0, code: 'not-paired' }],
    ['a server that refuses this device', { status: 401 }],
  ])('%s still opens, takes food, and is right again after pairing', async (_, e) => {
    server.err = Object.assign(new Error('This phone is not connected to a server.'), e)
    await show(<Today />, {}, { sync: { status: 'auth', auth: true } })
    expect(host.querySelector('[role=alert]')).toBeNull(); expect(text()).toContain('calories eaten'); expect(host.querySelector('.calm-do').disabled).toBe(false)
    server.err = null
    await act(async () => { useStore.setState({ sync: { status: 'ok', auth: false, lastSynced: 5 } }) }); await act(async () => {})
    expect(host.querySelector('.calm-num').textContent).toBe('860')
  })
  it('says how far over, never a minus', async () => {
    server.day.totals = { kcal: 2500, p: 150 }
    await show(<Today />)
    expect(host.querySelector('.calm-num').textContent).toBe('200'); expect(text()).toContain('calories over'); expect(text()).toContain('Protein done')
  })
  it('with no targets shows what was eaten and offers to set them', async () => {
    server.day.targets = {}; server.day.targetsFrom = null
    await show(<Today />)
    expect(host.querySelector('.calm-num').textContent).toBe('1,440'); expect(text()).toContain('calories eaten')
    await click(button('Set your targets')); expect(path).toBe('/setup')
  })
  it('someone new is asked first, once the server says so, and not in the middle of a workout', async () => {
    server.day.setup = 'new'
    await show(<Today />, { active: { id: 'w', entries: [] } }); expect(path).toBe('/')
    act(() => root.unmount()); root = createRoot(host); server.err = new Error('no network')
    await show(<Today />); expect(host.querySelector('.calm-num').textContent).toBe('860'); expect(path).toBe('/')   // only what this phone remembers
    act(() => root.unmount()); root = createRoot(host); server.err = null
    await show(<Today />); expect(path).toBe('/setup')
  })
  it.each(['done', 'skipped'])('setup %s: Today stays', async setup => { server.day.setup = setup; await show(<Today />); expect(path).toBe('/') })
  it('no target after the setup is left alone', async () => {
    Object.assign(server.day, { targets: {}, targetsFrom: null, setup: 'done' }); await show(<Today />); expect(button('Set your targets')).toBeFalsy()
  })
  it('says a refusal and tries again', async () => {
    server.err = Object.assign(new Error('Not a date'), { status: 400 })
    await show(<Today />)
    expect(text()).toContain('Not a date')
    server.err = null; await click(button('Try again')); expect(text()).toContain('calories left')
  })
})

describe('Train', () => {
  it("is today's workout and Start", async () => {
    await show(<Train />, { routines: R, week: { [wday(0)]: 'r1' }, workouts: [W(addDays(today, -7))] })
    expect(host.querySelector('h1').textContent).toBe('Upper body')
    expect(text()).toContain('2 exercises, about 50 minutes')
    expect(host.querySelector('.calm-do').textContent).toBe('Start')
    await click(host.querySelector('.calm-week')); expect(path).toBe('/plan')
  })
  it('a rest day names the next one and still lets you train', async () => {
    await show(<Train />, { routines: R, week: { [wday(1)]: 'r1' } })
    expect(text()).toContain('Rest day'); expect(text()).toContain('Next: Upper body')
    await click(button('Train anyway')); expect(path).toBe('/workout')
  })
  it('a running workout is Resume, even on a rest day', async () => {
    await show(<Train />, { routines: R, active: { id: 'a', name: 'Legs', start: Date.now() - 1000, entries: [] } })
    expect(host.querySelector('h1').textContent).toBe('Legs')
    await click(button('Resume')); expect(path).toBe('/workout')
  })
  it('logged today is Done', async () => {
    await show(<Train />, { routines: R, week: { [wday(0)]: 'r1' }, workouts: [W(today)] })
    expect(host.querySelector('h1').textContent).toBe('Done'); expect(text()).toContain('Train again')
  })
  it('routines that are still empty are no plan either, but one set for today asks for its exercises', async () => {
    const empty = [{ id: 'e1', name: 'New routine', ex: [] }, { id: 'e2', name: 'New routine', ex: [] }]
    await show(<Train />, { routines: empty })
    expect(host.querySelector('h1').textContent).toBe('No plan yet'); expect(button('Choose a plan')).toBeTruthy(); expect(text()).not.toContain('Rest day')
    await show(<Train />, { routines: empty, week: { [wday(0)]: 'e1' } })
    expect(host.querySelector('h1').textContent).toBe('New routine'); expect(button('Add exercises')).toBeTruthy()
  })
  it('with no routines offers a ready-made plan or your own', async () => {
    await show(<Train />, { routines: [] })
    await click(button('Choose a plan')); expect(useUI.getState().sheets).toHaveLength(1)
    await click(button('Build my own')); expect(path).toBe('/plan')
  })
  it('usualMinutes: the middle of the last few, to five minutes, nothing without a real one', () => {
    const w = m => W(today, { start: 1e12, end: 1e12 + m * 60000 })
    expect(usualMinutes([w(41), w(50), w(90)], ['r1'])).toBe(50)
    expect(usualMinutes([w(1)], ['r1'])).toBeNull(); expect(usualMinutes([w(50)], ['r2'])).toBeNull()
  })
  it('weekDots: seven days, done ones filled, no plan shown for days gone', () => {
    const S = { ...DEF, weekStart: 1, routines: R, week: { 1: 'r1', 3: 'r1', 5: 'r1' }, workouts: [W('2026-12-21')] }
    const d = weekDots(S, '2026-12-24')
    expect(d.map(x => x.iso)).toEqual(['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27'])
    expect(d.map(x => (x.done ? 'd' : x.planned ? 'p' : '-')).join('')).toBe('d---p--'); expect(d[3].today).toBe(true)
  })
})

describe('Me', () => {
  const bw = [[-30, 83], [-20, 82.4], [-10, 81.8], [0, 81]].map(([n, w]) => ({ d: addDays(today, n), w }))
  it('is the weight, and dragging the line goes back in time', async () => {
    await show(<Me />, { bodyweight: bw }, { config: {} })
    expect(host.querySelector('.calm-num').textContent).toBe('81'); expect(text()).toContain('kg, today'); expect(text()).toContain('Down 2 kg since')
    const r = host.querySelector('input[type=range]')
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(r, '330'); r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true })) })
    expect(host.querySelector('.calm-num').textContent).toBe('82.4'); expect(text()).toContain('Down 0.6 kg since')
  })
  it('starts empty with Log, and Settings a tap away', async () => {
    await show(<Me />, { bodyweight: [] }, { config: {} })
    expect(text()).toContain('No weight yet'); expect(host.querySelector('.calm-drag')).toBeNull(); expect(button('Talk to Coach')).toBeUndefined()
    await click(button('Log')); expect(useUI.getState().sheets).toHaveLength(1)
    await click(button('Settings')); expect(path).toBe('/settings')
  })
  it('Log: weight, measurements and photo, each with when it was last done, and each opens its own', async () => {
    const S = { bodyweight: bw, measurements: [{ d: addDays(today, -1), waist: 86.4, neck: 33, other: [] }], dayPhotos: { ['a'.repeat(64)]: { d: addDays(today, -3), mime: 'image/jpeg', kind: 'image', size: 9 } } }
    const sheet = async () => { const h = document.createElement('div'); document.body.appendChild(h); const r = createRoot(h), x = useUI.getState().sheets.at(-1); await act(async () => r.render(x.render(() => useUI.getState().closeSheet(x.id)))); return [h, () => { act(() => r.unmount()); h.remove() }] }
    const row = (h, l) => [...h.querySelectorAll('button')].find(b => b.textContent.startsWith(l))
    await show(<Me />, S, { config: {} }); await click(button('Log'))
    let [h, done] = await sheet(); expect(row(h, 'Weight').textContent).toContain('81 kg, today'); expect(row(h, 'Measurements').textContent).toContain('Yesterday')
    await click(row(h, 'Measurements')); done(); [h, done] = await sheet()
    // Only what was measured before, with its last value; the rest one tap away.
    expect(h.querySelectorAll('.measure-field')).toHaveLength(2); expect(h.textContent).toContain('last 34')
    await click(row(h, 'More measurements')); expect(h.querySelectorAll('.measure-field').length).toBeGreaterThan(6); done()
    // Measured today already: that one opens, it is not refused.
    await show(<Me />, { ...S, measurements: [{ d: today, waist: 85, other: [] }] }, { config: {} }); await click(button('Log')); [h, done] = await sheet()
    await click(row(h, 'Measurements')); done(); [h, done] = await sheet(); expect(h.textContent).toContain('Edit measurements'); done()
  })
  it('lastText reads like a person, with the year once it is another one', async () => {
    const { lastText } = await import('../components/LogSheet.jsx')
    expect([null, '2027-01-01', '2026-12-31', '2026-12-28', '2026-09-12'].map(d => lastText(d, '2027-01-01'))).toEqual(['Not yet', 'Today', 'Yesterday', '4 days ago', '12 Sept 2026'])
  })
  it('Talk to Coach is there when the server has the Coach', async () => {
    await show(<Me />, { bodyweight: bw }, { config: { coach: { enabled: true } } })
    await click(button('Talk to Coach')); expect(path).toBe('/coach')
  })
  it('weightLine: one point a day, the last twelve weeks, bad rows left out', () => {
    const l = weightLine([{ d: '2026-01-01', w: 90 }, { d: '2026-12-20', w: 81 }, { d: '2026-12-20', w: 80.5 }, { d: '2026-12-22', w: 0 }, null, { d: '2026-12-24', w: 80 }], '2026-12-24')
    expect(l.map(p => p.w)).toEqual([80.5, 80]); expect(l[0].x).toBeLessThan(l[1].x); expect(l.every(p => Number.isFinite(p.y))).toBe(true)
    expect(weightLine([{ d: '2026-12-24', w: 80 }], '2026-12-24')).toHaveLength(1)
  })
  it('photoNear: the closest within ten days, else none', () => {
    const p = ['2026-12-01', '2026-12-18'].map(d => ({ d }))
    expect(photoNear(p, '2026-12-16').d).toBe('2026-12-18'); expect(photoNear(p, '2026-10-01')).toBeNull()
  })
  it('whenText reads like a person', () => {
    expect(['2026-12-24', '2026-12-23', '2026-12-20', '2026-11-06'].map(d => whenText(d, '2026-12-24'))).toEqual(['today', 'yesterday', '4 days ago', '6 Nov'])
  })
})
