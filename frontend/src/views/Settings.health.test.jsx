// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Settings from './Settings.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

// #200: the Health Connect card. Only on the Android app, only where Health Connect is there or
// can be installed, off until switched on, and turning it off asks what happens to what was
// already written. lib/health-sync.js is mocked; its own tests cover the writing.
const mocks = vi.hoisted(() => {
  const state = { S: null, MOBILE: true, android: true, status: { status: 'available', granted: false }, health: { on: false, written: {}, error: null } }
  state.snapshot = () => ({
    S: state.S, user: state.user || null, update: vi.fn(),
    replaceState: vi.fn(), setUser: vi.fn(), pullState: vi.fn(), pushState: vi.fn(),
    signOut: vi.fn(), signOutAll: vi.fn(), resetDemo: vi.fn(), disconnectServer: vi.fn(),
  })
  state.enableHealth = vi.fn(async () => { state.health = { ...state.health, on: true }; return { ok: true, health: state.health } })
  state.disableHealth = vi.fn(async ({ removeWritten }) => { state.health = { ...state.health, on: false, written: removeWritten ? {} : state.health.written }; return state.health })
  state.openHealthConnect = vi.fn(async () => {})
  state.readGrant = true
  state.enableRead = vi.fn(async kind => {
    if (!state.readGrant) return { ok: false, reason: 'denied' }
    state.health = { ...state.health, [{ hr: 'readHr', weight: 'readWeight', daily: 'readDaily' }[kind]]: true }
    return { ok: true, health: state.health }
  })
  state.disableRead = vi.fn(async kind => { state.health = { ...state.health, [{ hr: 'readHr', weight: 'readWeight', daily: 'readDaily' }[kind]]: false }; return state.health })
  state.setShareWeekly = vi.fn(async on => { state.health = { ...state.health, shareWeekly: on, shareError: state.shareFail || null }; if (state.shareFail && !on) state.health.shareWeekly = true; return state.health })
  state.readDailyNow = vi.fn(async () => {})
  state.menuSheet = vi.fn()
  state.toast = vi.fn()
  return state
})
vi.mock('../store/useStore.js', () => {
  const useStore = selector => selector ? selector(mocks.snapshot()) : mocks.snapshot()
  useStore.getState = mocks.snapshot
  return { useStore, DEF: { reminder: { time: '17:30' } }, hasData: () => false }
})
vi.mock('../store/useUI.js', () => {
  const snap = () => ({ toast: mocks.toast, openSheet: vi.fn() })
  const useUI = selector => selector ? selector(snap()) : snap()
  useUI.getState = snap
  return { useUI }
})
vi.mock('react-router-dom', () => ({ useNavigate: () => () => {} }))
vi.mock('../lib/api.js', () => ({ api: vi.fn(), webauthnOK: () => false, passkeyLogin: vi.fn(), passkeyRegister: vi.fn(), IS_ANDROID: false }))
vi.mock('../lib/push.js', () => ({ pushSupported: () => false, enablePush: vi.fn(), disablePush: vi.fn(), sendTestPush: vi.fn() }))
vi.mock('../lib/wakelock.js', () => ({ wakeLockSupported: () => false }))
vi.mock('../lib/mobile.js', () => ({
  get MOBILE() { return mocks.MOBILE },
  isAndroid: () => Promise.resolve(mocks.android),
  shareExport: vi.fn(), syncReminder: vi.fn(),
}))
vi.mock('../lib/update.js', () => ({ checkForUpdate: () => Promise.resolve({ hasUpdate: false }), downloadAndInstall: vi.fn() }))
vi.mock('../lib/health-sync.js', () => ({
  healthStatus: () => Promise.resolve(mocks.status),
  loadHealth: () => Promise.resolve(mocks.health),
  readDailyNow: (...a) => mocks.readDailyNow(...a),
  enableHealth: (...a) => mocks.enableHealth(...a),
  disableHealth: (...a) => mocks.disableHealth(...a),
  openHealthConnect: (...a) => mocks.openHealthConnect(...a),
  onHealthChange: () => () => {},
  enableRead: (...a) => mocks.enableRead(...a),
  disableRead: (...a) => mocks.disableRead(...a),
  setShareWeekly: (...a) => mocks.setShareWeekly(...a),
}))
vi.mock('./MobileOnboarding.jsx', () => ({ ConnectSheet: () => null }))
vi.mock('../sheets.jsx', () => ({
  starterPlanSheet: vi.fn(), confirmSheet: vi.fn(), importFromApp: vi.fn(),
  importFromHevy: vi.fn(), equipmentProfileSheet: vi.fn(), menuSheet: (...a) => mocks.menuSheet(...a),
}))

globalThis.__APP_VERSION__ ??= 'test'

let host, root
beforeEach(() => {
  mocks.S = { unit: 'kg', restSec: 90, restPauseSec: 15, sound: false, effort: 'none', gifSize: 'full', workouts: [], routines: [], exWeights: {} }
  mocks.MOBILE = true
  mocks.android = true
  mocks.status = { status: 'available', granted: false }
  mocks.health = { on: false, written: {}, error: null }
  mocks.readGrant = true
  for (const k of ['enableHealth', 'disableHealth', 'openHealthConnect', 'menuSheet', 'toast', 'enableRead', 'disableRead']) mocks[k].mockClear()
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

const mount = async () => {
  // Since 1.4.4 the card is a page of its own under Integrations, one per platform.
  await act(async () => { root.render(<Settings page={mocks.android ? 'health-connect' : 'apple-health'} />) })
  await act(async () => { await Promise.resolve(); await Promise.resolve() })
}
const row = text => [...host.querySelectorAll('.lrow')].find(r => r.textContent.includes(text))
const writeSwitch = () => row('Write to Health Connect')?.querySelector('[role="switch"]')

describe('Settings — Health Connect', () => {
  it('is not there on the web build, on iOS, or on a phone without Health Connect', async () => {
    mocks.MOBILE = false
    await mount()
    expect(row('Health Connect')).toBeUndefined()

    mocks.MOBILE = true
    mocks.android = false
    await mount()
    expect(row('Health Connect')).toBeUndefined()

    mocks.android = true
    mocks.status = { status: 'unsupported', granted: false }
    await mount()
    expect(row('Health Connect')).toBeUndefined()
  })

  it('starts off, and turning it on goes through enableHealth', async () => {
    await mount()
    expect(writeSwitch().getAttribute('aria-checked')).toBe('false')
    expect(row('Open Health Connect')).toBeUndefined()
    await act(async () => { writeSwitch().click() })
    expect(mocks.enableHealth).toHaveBeenCalledTimes(1)
    expect(writeSwitch().getAttribute('aria-checked')).toBe('true')
    expect(row('Open Health Connect')).toBeTruthy()
  })

  it('turning it off asks whether to keep or remove what was written', async () => {
    mocks.health = { on: true, written: { 'opengym-w-w1': { k: 'session', h: 'x' } }, error: null }
    await mount()
    act(() => { writeSwitch().click() })
    expect(mocks.disableHealth).not.toHaveBeenCalled()
    const items = mocks.menuSheet.mock.calls[0][0].items
    await act(async () => { await items[1].onClick() })
    expect(mocks.disableHealth).toHaveBeenCalledWith({ removeWritten: true })
    expect(writeSwitch().getAttribute('aria-checked')).toBe('false')
  })

  it('offers to grant the permission again when Health Connect refused it', async () => {
    mocks.health = { on: true, written: {}, error: 'permission' }
    await mount()
    await act(async () => { row('Permission withdrawn').click() })
    expect(mocks.enableHealth).toHaveBeenCalledTimes(1)
  })

  it('points to installing Health Connect where it is an app of its own', async () => {
    mocks.status = { status: 'missing', granted: false }
    await mount()
    expect(writeSwitch()).toBeUndefined()
    await act(async () => { row('Install Health Connect').click() })
    expect(mocks.openHealthConnect).toHaveBeenCalledTimes(1)
  })
})

// The iPhone app: the same card for Apple Health, the switch the Apple Watch app goes by too.
describe('Settings — Apple Health', () => {
  beforeEach(() => { mocks.android = false; mocks.status = { status: 'available', granted: false, platform: 'ios' } })
  const appleSwitch = () => row('Write to Apple Health')?.querySelector('[role="switch"]')

  it('is there on the iPhone app, in Apple Health words', async () => {
    await mount()
    expect(appleSwitch().getAttribute('aria-checked')).toBe('false')
    expect(row('Health Connect')).toBeUndefined()
    await act(async () => { appleSwitch().click() })
    expect(mocks.enableHealth).toHaveBeenCalledTimes(1)
    expect(mocks.toast).toHaveBeenCalledWith('Writing to Apple Health')
    expect(row('Open Apple Health')).toBeTruthy()
  })

  it('asks in Apple Health words before turning it off', async () => {
    mocks.health = { on: true, written: {}, error: null }
    await mount()
    act(() => { appleSwitch().click() })
    expect(mocks.menuSheet.mock.calls[0][0].title).toBe('Stop writing to Apple Health?')
  })

  it('is not there on an iPhone without Apple Health', async () => {
    mocks.status = { status: 'unsupported', granted: false, platform: 'ios' }
    await mount()
    expect(appleSwitch()).toBeUndefined()
  })
})

// v1.4.3: reading heart rate and weigh-ins back, each its own switch, independent of writing.
describe('Settings — reading back', () => {
  const sw = text => row(text)?.querySelector('[role="switch"]')

  it('offers both reads, off, next to the write switch on Android and iPhone', async () => {
    await mount()
    expect(sw('Heart rate from your watch').getAttribute('aria-checked')).toBe('false')
    expect(sw('Weigh-ins from other apps').getAttribute('aria-checked')).toBe('false')
    mocks.android = false
    mocks.status = { status: 'available', granted: false, platform: 'ios' }
    await mount()
    expect(sw('Heart rate from your watch')).toBeTruthy()
  })

  it('turns one on without the write switch and without the other read', async () => {
    await mount()
    await act(async () => { sw('Heart rate from your watch').click() })
    expect(mocks.enableRead).toHaveBeenCalledWith('hr', expect.any(Function))
    expect(sw('Heart rate from your watch').getAttribute('aria-checked')).toBe('true')
    expect(sw('Weigh-ins from other apps').getAttribute('aria-checked')).toBe('false')
    expect(writeSwitch().getAttribute('aria-checked')).toBe('false')
    expect(mocks.enableHealth).not.toHaveBeenCalled()
    expect(host.textContent).toContain('Fitrix reads only while it is open')
    expect(row('Open Health Connect')).toBeTruthy()
  })

  it('says so when the permission was not granted', async () => {
    mocks.readGrant = false
    await mount()
    await act(async () => { sw('Weigh-ins from other apps').click() })
    expect(mocks.toast).toHaveBeenCalledWith('Health Connect permission not granted')
    expect(sw('Weigh-ins from other apps').getAttribute('aria-checked')).toBe('false')
  })

  it('turns off without asking, and offers to ask again after a withdrawn permission', async () => {
    mocks.health = { on: false, written: {}, error: null, readWeight: true, readError: 'permission' }
    await mount()
    await act(async () => { row('Permission withdrawn').click() })
    expect(mocks.enableRead).toHaveBeenCalledWith('weight', expect.any(Function))
    await act(async () => { sw('Weigh-ins from other apps').click() })
    expect(mocks.disableRead).toHaveBeenCalledWith('weight')
    expect(mocks.menuSheet).not.toHaveBeenCalled()
  })
})

// The daily numbers (steps, sleep, resting heart rate): Android only, its own switch, off by default.
describe('Settings — daily numbers', () => {
  const sw = text => row(text)?.querySelector('[role="switch"]')
  const TITLE = 'Steps, sleep and resting heart rate'

  it('is offered on Android, off, independent of the other switches', async () => {
    await mount()
    expect(sw(TITLE).getAttribute('aria-checked')).toBe('false')
    await act(async () => { sw(TITLE).click() })
    expect(mocks.enableRead).toHaveBeenCalledWith('daily', expect.any(Function))
    expect(sw(TITLE).getAttribute('aria-checked')).toBe('true')
    expect(sw('Heart rate from your watch').getAttribute('aria-checked')).toBe('false')
    expect(writeSwitch().getAttribute('aria-checked')).toBe('false')
    expect(row('Open Health Connect')).toBeTruthy()
  })

  it('turns off without asking', async () => {
    mocks.health = { on: false, written: {}, error: null, readDaily: true }
    await mount()
    await act(async () => { sw(TITLE).click() })
    expect(mocks.disableRead).toHaveBeenCalledWith('daily')
    expect(mocks.menuSheet).not.toHaveBeenCalled()
  })

  it('is not there on the iPhone', async () => {
    mocks.android = false
    mocks.status = { status: 'available', granted: false, platform: 'ios' }
    await mount()
    expect(row(TITLE)).toBeFalsy()
  })
})

// Heart rate and calories were in Health Connect for weeks and never reached Fitrix, and nothing said so.
describe('Settings: what is not allowed yet', () => {
  const some = { steps: true, sleep: true, heartRate: false, calories: false, restingHeartRate: false, distance: false, workouts: true, oxygen: true, history: true }
  const all = Object.fromEntries(Object.keys(some).map(k => [k, true]))
  const on = read => { mocks.status = { status: 'available', granted: false, platform: 'android', daily: 2, history: true, read }; mocks.health = { on: false, written: {}, error: null, readDaily: true } }
  it('is named, and a tap asks for it', async () => {
    on(some); await mount()
    const r = row('Not allowed yet: heart rate and calories burned'); expect(r).toBeTruthy(); expect(r.textContent).toContain('Allow all')
    mocks.openHealthConnect.mockClear(); mocks.enableRead.mockImplementationOnce(async () => { mocks.status = { ...mocks.status, read: all }; return { ok: true, health: mocks.health } })
    await act(async () => { (r.closest('button') || r.querySelector('button') || r).click() })
    expect(mocks.enableRead).toHaveBeenCalledWith('daily', expect.any(Function)); expect(mocks.openHealthConnect).not.toHaveBeenCalled(); expect(row('Not allowed yet')).toBeFalsy()
  })
  it('Android asks no more: Health Connect opens, with where to tap; and coming back reads at once', async () => {
    on(some); await mount(); mocks.openHealthConnect.mockClear(); mocks.readDailyNow.mockClear()
    const r = row('Not allowed yet')
    await act(async () => { (r.closest('button') || r.querySelector('button') || r).click() })
    expect(mocks.openHealthConnect).toHaveBeenCalled(); expect(mocks.toast).toHaveBeenCalledWith(expect.stringContaining('App permissions, Fitrix'))
    mocks.status = { ...mocks.status, read: all }
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
    expect(mocks.readDailyNow).toHaveBeenCalledTimes(1); expect(row('Not allowed yet')).toBeFalsy()
  })
  it('what the phone handed over, in words', async () => {
    on({ ...all, calories: false }); mocks.health.arrived = { since: '2026-10-03', apps: ['com.android.healthconnect.phone.jd786bb4f8a8', 'com.xiaomi.wearable', 'com.android.healthconnect.phone.j67a92b9cc'], kinds: { steps: { n: 90, days: 30 }, sleep: { n: 1, days: 1 }, hr: { n: 1204, days: 3 }, cal: { n: 0, days: 0 } } }
    await mount(); const r = row('What your phone handed over').textContent
    expect(r).toContain('Since 3 Oct: steps 30 days, sleep 1 day, heart rate 3 days (1,204 readings), calories not allowed, distance nothing'); expect(r).toContain('From your phone, Mi Fitness.')
  })
  it('only the extras missing: said without a warning; nothing missing: nothing', async () => {
    on({ ...all, distance: false }); await mount(); expect(row('Not allowed yet')).toBeFalsy(); expect(row('Read more from Health Connect').textContent).toContain('Also distance.')
  })
})

// The weekly averages on the owner's server: only with the daily read on and someone signed in.
describe('Settings — weekly averages on my server', () => {
  const sw = text => row(text)?.querySelector('[role="switch"]')
  const TITLE = 'Keep weekly averages on my Fitrix server'
  const reset = () => { mocks.user = null; mocks.shareFail = null }

  it('is not offered without the daily read, or when not signed in to a server', async () => {
    reset()
    mocks.user = { id: 'u1' }
    mocks.health = { on: false, written: {}, error: null, readDaily: false }
    await mount()
    expect(row(TITLE)).toBeFalsy()
    act(() => root.unmount()); host.remove()
    host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host)
    mocks.user = null
    mocks.health = { on: false, written: {}, error: null, readDaily: true }
    await mount()
    expect(row(TITLE)).toBeFalsy()
  })

  it('off by default; on sends, says what goes and who does not see it', async () => {
    reset()
    mocks.user = { id: 'u1' }
    mocks.health = { on: false, written: {}, error: null, readDaily: true }
    await mount()
    expect(sw(TITLE).getAttribute('aria-checked')).toBe('false')
    expect(row(TITLE).textContent).toContain('Never the day-by-day numbers')
    expect(row(TITLE).textContent).toContain('Not shown to your partner or trainer')
    await act(async () => { sw(TITLE).click() })
    expect(mocks.setShareWeekly).toHaveBeenCalledWith(true, expect.any(Function))
    expect(sw(TITLE).getAttribute('aria-checked')).toBe('true')
  })

  it('a server it cannot reach is said, not hidden', async () => {
    reset()
    mocks.user = { id: 'u1' }
    mocks.shareFail = 'offline'
    mocks.health = { on: false, written: {}, error: null, readDaily: true, shareWeekly: true }
    await mount()
    await act(async () => { sw(TITLE).click() })
    expect(mocks.toast).toHaveBeenCalledWith(expect.stringContaining('still there'))
    expect(sw(TITLE).getAttribute('aria-checked')).toBe('true')
    mocks.shareFail = null
  })
})
