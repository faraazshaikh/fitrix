// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { newVersionReady, safeToReload, takeNewVersion, watchNewVersion } from './new-version.js'

const target = extra => Object.assign(new EventTarget(), extra)
let t, sw, doc, reload, ok, update, kept
const start = (over = {}) => watchNewVersion({ sw, doc, win: window, canReload: () => ok, reload, now: () => t, store: { getItem: k => kept[k] ?? null, setItem: (k, v) => { kept[k] = v } }, ...over })
const takeover = () => sw.dispatchEvent(new Event('controllerchange'))
const show = v => { doc.visibilityState = v; doc.dispatchEvent(new Event('visibilitychange')) }
beforeEach(() => {
  t = 1e12; ok = true; kept = {}; reload = vi.fn(); update = vi.fn()
  sw = target({ controller: {}, getRegistration: async () => ({ update }) }); doc = target({ visibilityState: 'visible' })
})

describe('a new version taking over', () => {
  it('loads itself when the app was just opened and not touched', () => { start(); takeover(); expect(reload).toHaveBeenCalledTimes(1) })
  it('waits while someone is using it, and does it when they leave the app', () => {
    start(); doc.dispatchEvent(new Event('pointerdown')); takeover()
    expect(reload).not.toHaveBeenCalled(); expect(newVersionReady()).toBe(true)
    show('hidden'); expect(reload).toHaveBeenCalledTimes(1)
  })
  it('never in the middle of something, however often the app is left; afterwards it does', () => {
    ok = false; start(); takeover(); show('hidden'); show('visible'); show('hidden')
    expect(reload).not.toHaveBeenCalled()
    ok = true; show('visible'); expect(reload).toHaveBeenCalledTimes(1)
  })
  it('the first visit is already the newest: no reload', () => { sw.controller = null; start(); takeover(); expect(reload).not.toHaveBeenCalled(); takeover(); expect(reload).toHaveBeenCalledTimes(1) })
  it('cannot go round in circles, and does nothing where it cannot remember that', () => {
    start(); takeover(); takeover(); takeover(); expect(reload).toHaveBeenCalledTimes(1)
    t += 11 * 60000; takeover(); expect(reload).toHaveBeenCalledTimes(2)
    const none = vi.fn()
    start({ reload: none, store: { getItem() { throw new Error('refused') }, setItem() {} } }); takeover(); expect(none).not.toHaveBeenCalled()
  })
  it('asks for a new version on coming back after a while, not each time', async () => {
    start(); show('hidden'); show('visible'); await Promise.resolve(); expect(update).not.toHaveBeenCalled()
    t += 11 * 60000; show('hidden'); show('visible'); await new Promise(r => setTimeout(r)); expect(update).toHaveBeenCalledTimes(1)
  })
  it('a pull-down brings a waiting version in at once, and one that is just arriving', async () => {
    start(); doc.dispatchEvent(new Event('pointerdown')); takeover()
    expect(await takeNewVersion({ sw })).toBe(true); expect(reload).toHaveBeenCalledTimes(1)
    t += 11 * 60000
    sw.getRegistration = async () => ({ update, installing: {} })
    setTimeout(takeover, 20)
    expect(await takeNewVersion({ sw })).toBe(true); expect(reload).toHaveBeenCalledTimes(2)
    sw.getRegistration = async () => ({ update })
    expect(await takeNewVersion({ sw })).toBe(false)
  })
  it('a browser without service workers is left alone', () => { expect(watchNewVersion({ sw: undefined, canReload: () => true, win: { get sessionStorage() { return null } }, doc }).tryNow()).toBe(false) })
})

describe('when it is safe', () => {
  const at = over => safeToReload({ state: {}, sheets: 0, path: '/home', doc: document, ...over })
  beforeEach(() => { document.body.innerHTML = '' })
  it('on an ordinary screen', () => { expect(at()).toBe(true) })
  it('not in a workout, a sheet, a talk with Coach, or a routine being edited', () => {
    expect(at({ state: { active: { id: 1 } } })).toBe(false)
    expect(at({ sheets: 1 })).toBe(false)
    expect(at({ path: '/plan' })).toBe(true)
    for (const path of ['/workout', '/coach/checkin', '/coach', '/plan/r/r1', '/checkin']) expect(at({ path })).toBe(false)
  })
  it('not with words typed in', () => {
    document.body.innerHTML = '<textarea></textarea><input type="checkbox" value="on">'
    expect(at()).toBe(true)
    document.querySelector('textarea').value = 'half a note'
    expect(at()).toBe(false)
  })
})
