// @vitest-environment happy-dom
import React, { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'

const calls = vi.hoisted(() => [])
const server = vi.hoisted(() => ({ day: null, status: null }))
vi.mock('../lib/api.js', () => ({
  api: vi.fn(async (path, opts) => {
    calls.push([path, opts && opts.body ? JSON.parse(opts.body) : null])
    if (server.off) throw new TypeError('Failed to fetch')
    if (path.startsWith('/api/diary/day')) { const w = server.slow[path.slice(-10)]; if (w) return w; return server.day }
    if (path === '/api/foods/status') return server.status
    if (path === '/api/diary/water') { const b = JSON.parse(opts.body); server.day.water = Math.max(0, server.day.water + b.ml); return { ok: true, water: server.day.water } }
    if (path === '/api/diary/habit') { const b = JSON.parse(opts.body); return { ok: true, habits: b.done ? { [b.id]: true } : {} } }
    throw new Error('unexpected ' + path)
  }),
}))
import Food from './Food.jsx'

let host, root
beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  calls.length = 0; localStorage.clear(); server.slow = {}; server.off = false
  server.day = {
    date: '2026-12-09',
    food: [{ id: 'e1', slot: 'lunch', name: 'Dal tadka', qty: 1, unit: 'serving', unitName: 'bowl', g: 250, kcal: 300, p: 15, c: 37.5, f: 10 },
      { id: 'e2', slot: 'snacks', name: 'Biscuits', src: 'quick', kcal: 120 }],
    totals: { kcal: 420, p: 15, c: 37.5, f: 10 }, water: 750, habits: {},
    habitList: [{ id: 'h1', name: '10k steps' }], targets: { kcal: 1800, p: 110, water: 2500 }, targetsFrom: 'own',
  }
  server.status = { imported: false, count: 0 }
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host)
  useUI.setState({ toast: vi.fn() })
})
afterEach(() => { act(() => root.unmount()); host.remove() })

const mount = async user => {
  useStore.setState({ user })
  await act(async () => { root.render(<MemoryRouter><Food /></MemoryRouter>) })
  await act(async () => {})
}
const button = label => [...host.querySelectorAll('button')].find(b => b.textContent.trim() === label)

describe('the Food screen', () => {
  it('asks to sign in to a server, and asks the server nothing, without a profile', async () => {
    await mount(null)
    expect(host.textContent).toContain('Sign in to your server')
    expect(calls).toEqual([])
  })

  it('shows the day against the targets, by meal, calmly', async () => {
    await mount({ id: 'u1', name: 'Ann' })
    expect(host.textContent).toContain('420')
    expect(host.textContent).toContain('1,380 left of 1,800')
    expect(host.querySelector('[data-slot="lunch"]').textContent).toContain('Dal tadka')
    expect(host.querySelector('[data-slot="lunch"]').textContent).toContain('1 bowl')
    expect(host.querySelector('[data-slot="snacks"]').textContent).toContain('Quick add')
    expect(host.textContent).toContain('750 ml of 2.5 l')
  })

  it('says how far over, in the same words and colours as under', async () => {
    server.day.totals.kcal = 2000
    await mount({ id: 'u1', name: 'Ann' })
    expect(host.textContent).toContain('200 over your 1,800')
  })

  it('adds water and ticks a habit through the server', async () => {
    await mount({ id: 'u1', name: 'Ann' })
    await act(async () => { button('+ 250 ml').click() })
    expect(calls.find(c => c[0] === '/api/diary/water')[1]).toMatchObject({ ml: 250 })
    expect(host.textContent).toContain('1 l of 2.5 l')
    const box = host.querySelector('.food-habits input[type="checkbox"], .food-habits [role="checkbox"]')
    await act(async () => { box.click() })
    expect(calls.at(-1)[0]).toBe('/api/diary/habit')
    expect(calls.at(-1)[1]).toMatchObject({ id: 'h1', done: true })
  })

  it('offers the admin the food list download, and only the admin', async () => {
    await mount({ id: 'u1', name: 'Ann' })
    expect(host.textContent).toContain('not on this server yet')
    expect(button('Add the food list')).toBeUndefined()
    await act(async () => { root.unmount() })
    root = createRoot(host)
    await mount({ id: 'a1', name: 'Boss', admin: true })
    expect(button('Add the food list')).toBeTruthy()
  })

  it('M4: a slow answer for one day is never shown under another', async () => {
    await mount({ id: 'u1', name: 'Ann' })
    let answer
    const y = calls.find(c => c[0].startsWith('/api/diary/day'))[0].slice(-10)
    const before = new Date(Date.parse(y + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10)
    server.slow[before] = new Promise(r => { answer = r })
    await act(async () => { host.querySelector('[aria-label="Day before"]').click() })
    expect(host.textContent).not.toContain('Dal tadka')
    await act(async () => { host.querySelector('[aria-label="Day after"]').click() }); await act(async () => {})
    await act(async () => { answer({ ...server.day, food: [{ id: 'old', slot: 'lunch', name: 'Yesterday poha', kcal: 1 }] }) })
    expect(host.textContent).toContain('Dal tadka')
    expect(host.textContent).not.toContain('Yesterday poha')
  })
  it('M5: with no connection the day still opens, takes water, and sends it when back', async () => {
    await mount({ id: 'u1', name: 'Ann' })
    server.off = true
    await act(async () => { button('+ 250 ml').click() }); await act(async () => {})
    expect(host.textContent).toContain('kept on this phone')
    expect(host.querySelector('.food-water').textContent).toContain('1 l of')
    server.off = false; calls.length = 0
    await act(async () => { window.dispatchEvent(new Event('online')) }); await act(async () => {}); await act(async () => {})
    expect(calls.filter(c => c[0] === '/api/diary/water')).toHaveLength(1)
    expect(server.day.water).toBe(1000)
    expect(host.textContent).not.toContain('kept on this phone')
  })
})
