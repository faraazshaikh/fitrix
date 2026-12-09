// @vitest-environment happy-dom
// The tab bar is fixed on screen and re-renders on every store write — once a second for the
// whole of a rest. Its buttons must survive that: a component declared inside the render body is
// a new function each time, which React reads as a different type and rebuilds from scratch.
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import TabBar from './TabBar.jsx'
import { DEF, useStore } from '../store/useStore.js'

const where = vi.hoisted(() => ({ loc: { pathname: '/home' } }))
vi.mock('react-router-dom', () => ({
  useNavigate: () => () => {},
  useLocation: () => where.loc,
}))

globalThis.IS_REACT_ACT_ENVIRONMENT = true

let host, root, originalS, originalUser

beforeEach(() => {
  const store = useStore.getState()
  originalS = store.S
  originalUser = store.user
  useStore.setState({ S: JSON.parse(JSON.stringify(DEF)), user: { id: 1, name: 'test' } })
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  useStore.setState({ S: originalS, user: originalUser })
  where.loc = { pathname: '/home' }
})

const tabs = () => [...host.querySelectorAll('#tabbar button')]

describe('the tab bar across a store write', () => {
  it('keeps the very same buttons instead of rebuilding them every tick', () => {
    act(() => { root.render(<TabBar />) })
    const before = tabs()
    expect(before).toHaveLength(5)

    // What a rest does once a second: S is replaced, so everything reading it re-renders.
    act(() => { useStore.getState().update(s => { s.restSec = 91 }, false) })

    const after = tabs()
    expect(after).toHaveLength(before.length)
    after.forEach((el, i) => expect(el).toBe(before[i]))
  })

  it('still lights the tab for the route it is on, and follows a change of state', () => {
    act(() => { root.render(<TabBar />) })
    expect(tabs()[0].className).toBe('on')
    expect(tabs()[1].className).toBe('')
    expect(tabs()[2].className).toBe('')

    // a running session changes nothing on the bar: Start and Resume are on Home now
    act(() => { useStore.getState().update(s => { s.active = { id: 'a', entries: [], cur: 0 } }, false) })
    expect(tabs()).toHaveLength(5)
    expect(tabs()[0].className).toBe('on')
  })
})

// Settings → "Show connection status" off (#369, #330): a stuck sync shows as a dot on You, the
// tab Settings lives under, and the tab's name says it.
describe('the connection dot on You', () => {
  const you = () => tabs()[tabs().length - 1]
  it('is there for a sync problem only while the banner is switched off', () => {
    const original = useStore.getState().sync
    try {
      useStore.setState({ sync: { status: 'error', lastError: { status: 502 }, pending: true } })
      act(() => { root.render(<TabBar />) })
      expect(you().querySelector('.tab-dot')).toBeNull()
      act(() => { useStore.getState().update(s => { s.connStatus = false }, false) })
      expect(you().querySelector('.tab-dot')).not.toBeNull()
      expect(you().getAttribute('aria-label')).toBe('You, Connection problem')
      act(() => { useStore.setState({ sync: { status: 'ok', lastError: null, pending: false } }) })
      expect(you().querySelector('.tab-dot')).toBeNull()
      expect(you().getAttribute('aria-label')).toBeNull()
      expect(tabs()[0].querySelector('.tab-dot')).toBeNull()
    } finally { useStore.setState({ sync: original }) }
  })
})

// One icon per concept. Four tabs, each with its name under the icon: Home, Plan, Progress, You.
// Start moved to a big button on Home, and Exercises opens from Plan.
describe('the tab icons and labels', () => {
  const icon = el => el.querySelector('svg')?.getAttribute('data-icon')
  const label = el => el.querySelector('span:last-child').textContent
  it('labels every tab and uses one icon per concept', () => {
    act(() => { root.render(<TabBar />) })
    expect(tabs().map(icon)).toEqual(['house', 'calendar', 'flame', 'chart', 'personCircle'])
    expect(tabs().map(label)).toEqual(['Home', 'Plan', 'Food', 'Progress', 'You'])
  })
})

// A screen without a tab of its own keeps the tab it was opened from lit: Settings and the admin
// dashboard light You, the Exercises library and the muscle map light Plan.
describe('the tab a screen without its own lights', () => {
  const lit = () => tabs().filter(b => b.classList.contains('on')).map(b => b.textContent)
  it.each([
    ['/stats', 'Progress'], ['/history', 'Progress'], ['/structural-balance', 'Progress'], ['/progress-photos', 'Progress'], ['/measurements', 'Progress'],
    ['/settings', 'You'], ['/settings/units', 'You'], ['/settings/appearance', 'You'], ['/admin', 'You'],
    ['/checkin', 'Home'], ['/library', 'Plan'], ['/muscles', 'Plan'],
  ])('%s lights %s', (pathname, tab) => {
    where.loc = { pathname }
    act(() => { root.render(<TabBar />) })
    expect(lit()).toEqual([tab])
  })

  it('Muscles opened from Progress lights Progress, the way its back button goes', () => {
    where.loc = { pathname: '/muscles', state: { from: '/stats' } }
    act(() => { root.render(<TabBar />) })
    expect(lit()).toEqual(['Progress'])
  })
})
