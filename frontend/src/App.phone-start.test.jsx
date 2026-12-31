// @vitest-environment happy-dom
/* The phone build, whole: the real App, store and request code, with the phone's files and the server
   around it. 24 Dec 2026: Today was tested in the browser build only. There the server is known from
   the first moment; a phone reads it from a file first, and the screen had asked before that, so every
   start of the app said "Could not load today". No screen may ask before the phone knows whom. */
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => {
  vi.stubEnv('VITE_MOBILE', '1')
  return { files: new Map(), calls: [], read: null, server: null }
})
vi.mock('@capacitor/filesystem', () => ({
  Directory: { Data: 'DATA', Documents: 'DOCUMENTS', Cache: 'CACHE' },
  Encoding: { UTF8: 'utf8' },
  Filesystem: {
    readFile: async ({ path, directory }) => {
      if (path === 'opengym-remote.json') await h.read
      const k = directory + '/' + path
      if (!h.files.has(k)) throw new Error('File does not exist')
      return { data: h.files.get(k) }
    },
    writeFile: async ({ path, directory, data }) => { h.files.set(directory + '/' + path, data); return { uri: 'file://' + path } },
    deleteFile: async () => {}, stat: async () => ({}), readdir: async () => ({ files: [] }), mkdir: async () => {},
  },
}))
vi.mock('@capacitor/core', () => {
  const plugin = new Proxy({}, { get: (_, k) => (k === 'then' ? undefined : async () => ({ remove() {} })) })
  return { Capacitor: { getPlatform: () => 'android', isNativePlatform: () => true, convertFileSrc: x => x }, CapacitorHttp: plugin, registerPlugin: () => plugin }
})
vi.mock('@capacitor/local-notifications', () => ({ LocalNotifications: { cancel: async () => {}, checkPermissions: async () => ({ display: 'granted' }), requestPermissions: async () => ({ display: 'granted' }), schedule: async () => {}, addListener: async () => ({ remove() {} }) } }))
vi.mock('@capacitor/app', () => ({ App: { addListener: async () => ({ remove() {} }), getLaunchUrl: async () => null, getInfo: async () => ({ version: '1.9.0', build: '1' }), exitApp() {} } }))

import App from './App.jsx'
import { DEF, useStore } from './store/useStore.js'
import { useUI } from './store/useUI.js'
import { setRemoteAuth } from './lib/api.js'
import { setLinkUnread } from './lib/link-state.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const BASE = 'https://gym.example.com', USER = { id: 'u1', name: 'Ann', admin: true, trainer: true }
const COACH = { enabled: true, provider: 'x', review: true, chat: true }
const DAY = { food: [], totals: { kcal: 1440, p: 88, c: 0, f: 0 }, water: 0, habits: {}, habitList: [], targets: { kcal: 2300, p: 140 }, targetsFrom: 'own' }
const answer = (status, body) => ({ ok: status < 300, status, headers: { get: () => 'application/json' }, json: async () => body, text: async () => JSON.stringify(body) })
const paired = h => h?.Authorization === 'Bearer TOKEN'

let host, root
const wait = ms => act(async () => { await new Promise(r => setTimeout(r, ms)) })
const until = async fn => { for (let i = 0; i < 300 && !fn(); i++) await wait(10); return fn() }

beforeEach(() => {
  h.files.clear(); h.calls = []; localStorage.clear()
  const S = { ...JSON.parse(JSON.stringify(DEF)), _ts: 1000 }
  h.files.set('DATA/opengym-remote.json', JSON.stringify({ mode: 'remote', base: BASE, token: 'TOKEN', user: USER }))
  for (const [k, v] of Object.entries({ gym_state_v1: S, gym_user: USER, gym_sync: { rev: 5, ts: 1000 } })) localStorage.setItem(k, JSON.stringify(v))
  localStorage.setItem('gym_owner', USER.id)
  h.server = path => (path === '/api/me' ? answer(200, { user: USER }) : path === '/api/config' ? answer(200, { coach: COACH, allow_guest: true })
    : path.startsWith('/api/data/rev') ? answer(200, { rev: 5 }) : path === '/api/data' ? answer(200, { state: S, rev: 5 })
      : path.startsWith('/api/diary/day') ? answer(200, DAY) : answer(404, { error: 'not found' }))
  globalThis.fetch = window.fetch = vi.fn(async (url, init = {}) => {
    h.calls.push({ url: String(url), init })
    return String(url).startsWith(BASE) ? h.server(String(url).slice(BASE.length)) : answer(404, {})
  })
  window.scrollTo = vi.fn()
  setRemoteAuth('', null); setLinkUnread(true)   // a cold start: nothing read yet
  useStore.setState({ S, user: USER, ready: false, linked: false, config: null, sync: { status: 'ok', offline: false, auth: false, lastSynced: 1 } })
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host)
})
afterEach(async () => {
  await wait(20)
  act(() => root.unmount()); host.remove()
  useUI.setState({ sheets: [] }); useStore.setState({ user: null })
  localStorage.clear()
})

describe('the phone app opening', () => {
  it.each(['/home', '/food', '/train', '/me', '/plan', '/stats', '/history', '/library', '/measurements', '/progress-photos', '/settings', '/settings/account',
    '/coach', '/coach/intake', '/coach/setup', '/coach/checkin', '/coach/meal', '/admin', '/trainer', '/week'])('on %s asks nothing before it knows its server, and then only that one, as itself', async path => {
    let found; h.read = new Promise(r => { found = r })
    window.location.hash = '#' + path
    await act(async () => { root.render(<App />) })
    await wait(40)
    expect(h.calls).toEqual([])
    expect(host.querySelector('.page')).toBeNull()
    await act(async () => { found() })
    expect(await until(() => useStore.getState().ready)).toBe(true)
    expect(await until(() => host.querySelector('.page'))).toBeTruthy()
    await wait(60)
    const api = h.calls.filter(c => c.url.includes('/api/') && !c.url.includes('api.github.com'))
    expect(api.length).toBeGreaterThan(2)
    for (const c of api) { expect(c.url.startsWith(BASE + '/api/'), c.url).toBe(true); expect(paired(c.init.headers), c.url).toBe(true) }
    expect(host.textContent).not.toMatch(/not connected to a server|no longer paired|Something went wrong/i)
  }, 20000)

  it('shows the day without a word about the connection', async () => {
    h.read = null; window.location.hash = '#/home'
    await act(async () => { root.render(<App />) })
    expect(await until(() => host.querySelector('.calm-num')?.textContent === '860')).toBe(true)
    expect(host.querySelector('[role=alert]')).toBeNull(); expect(host.querySelector('.conn-bar')).toBeNull()
  })
})
