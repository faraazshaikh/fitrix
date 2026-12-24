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

let host, root, originalS, originalUser, originalGuest

beforeEach(() => {
  const store = useStore.getState()
  originalS = store.S
  originalUser = store.user
  originalGuest = store.isGuest
  useStore.setState({ S: JSON.parse(JSON.stringify(DEF)), user: { id: 1, name: 'test' } })
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  useStore.setState({ S: originalS, user: originalUser, isGuest: originalGuest })
  where.loc = { pathname: '/home' }
})

const tabs = () => [...host.querySelectorAll('#tabbar button')]

describe('the tab bar across a store write', () => {
  it('keeps the very same buttons instead of rebuilding them every tick', () => {
    act(() => { root.render(<TabBar />) })
    const before = tabs()
    expect(before).toHaveLength(3)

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

    // a running session is a dot on Train, where Resume is
    act(() => { useStore.getState().update(s => { s.active = { id: 'a', entries: [], cur: 0 } }, false) })
    expect(tabs()).toHaveLength(3)
    expect(tabs()[0].className).toBe('on')
    expect(tabs()[1].getAttribute('aria-label')).toBe('Train, workout running')
  })

  it('has no Today without a server to keep the food diary on', () => {
    useStore.setState({ user: null, isGuest: () => true })
    act(() => { root.render(<TabBar />) })
    expect(tabs().map(b => b.textContent)).toEqual(['Train', 'Me'])
  })
})

// Settings → "Show connection status" off (#369, #330): a stuck sync shows as a dot on Me, the
// tab Settings lives under, and the tab's name says it.
describe('the connection dot on Me', () => {
  const me = () => tabs()[tabs().length - 1]
  it('is there for a sync problem only while the banner is switched off', () => {
    const original = useStore.getState().sync
    try {
      useStore.setState({ sync: { status: 'error', lastError: { status: 502 }, pending: true } })
      act(() => { root.render(<TabBar />) })
      expect(me().querySelector('.tab-dot')).toBeNull()
      act(() => { useStore.getState().update(s => { s.connStatus = false }, false) })
      expect(me().querySelector('.tab-dot')).not.toBeNull()
      expect(me().getAttribute('aria-label')).toBe('Me, Connection problem')
      act(() => { useStore.setState({ sync: { status: 'ok', lastError: null, pending: false } }) })
      expect(me().querySelector('.tab-dot')).toBeNull()
      expect(me().getAttribute('aria-label')).toBeNull()
      expect(tabs()[0].querySelector('.tab-dot')).toBeNull()
    } finally { useStore.setState({ sync: original }) }
  })
})

it('three plain words, no icons', () => {
  act(() => { root.render(<TabBar />) })
  expect(tabs().map(b => b.textContent)).toEqual(['Today', 'Train', 'Me'])
  expect(host.querySelector('svg')).toBeNull()
  expect(tabs().map(b => b.getAttribute('aria-current'))).toEqual(['page', null, null])
})

// A screen without a tab of its own keeps the tab it was opened from lit.
describe('the tab a screen without its own lights', () => {
  const lit = () => tabs().filter(b => b.classList.contains('on')).map(b => b.textContent)
  it.each([
    ['/food', 'Today'], ['/plan', 'Train'], ['/plan/r/x', 'Train'], ['/library', 'Train'],
    ['/stats', 'Me'], ['/history', 'Me'], ['/progress-photos', 'Me'], ['/measurements', 'Me'], ['/week', 'Me'],
    ['/settings', 'Me'], ['/settings/units', 'Me'], ['/admin', 'Me'], ['/trainer', 'Me'],
  ])('%s lights %s', (pathname, tab) => {
    where.loc = { pathname }
    act(() => { root.render(<TabBar />) })
    expect(lit()).toEqual([tab])
  })
})
