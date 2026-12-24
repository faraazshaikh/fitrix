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
  useStore.setState({ user, ready: true })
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

  it('is one flat list with the water last, and no meals, macros or habits', async () => {
    await mount({ id: 'u1', name: 'Ann' })
    expect(host.querySelector('h1').textContent).toBe('420 eaten')
    expect(host.textContent).toContain('of 1,800')
    expect([...host.querySelectorAll('.calm-row')].map(r => r.textContent)).toEqual(['Dal tadka300', 'Biscuits120', 'Water, 750 ml+ glass'])
    expect(host.querySelector('.calm-row').getAttribute('aria-label')).toBe('Dal tadka, 1 bowl, 300 calories')
    for (const gone of ['Lunch', 'Carbs', 'Fat', 'Habits', '10k steps']) expect(host.textContent).not.toContain(gone)
  })

  it('a glass of water is one tap, and one more takes it back', async () => {
    await mount({ id: 'u1', name: 'Ann' })
    await act(async () => { button('+ glass').click() })
    expect(calls.find(c => c[0] === '/api/diary/water')[1]).toMatchObject({ ml: 250 })
    expect(host.textContent).toContain('Water, 1 l')
    const [, { onAction }] = useUI.getState().toast.mock.calls.at(-1)
    await act(async () => { await onAction() })
    expect(host.textContent).toContain('Water, 750 ml')
  })

  it('offers the admin the food list download, and only the admin', async () => {
    await mount({ id: 'u1', name: 'Ann' })
    expect(button('Add the Indian food list')).toBeUndefined()
    await act(async () => { root.unmount() })
    root = createRoot(host)
    await mount({ id: 'a1', name: 'Boss', admin: true })
    expect(button('Add the Indian food list')).toBeTruthy()
  })

  it('M4: a slow answer for one day is never shown under another', async () => {
    await mount({ id: 'u1', name: 'Ann' })
    let answer
    const y = calls.find(c => c[0].startsWith('/api/diary/day'))[0].slice(-10)
    const before = new Date(Date.parse(y + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10)
    server.slow[before] = new Promise(r => { answer = r })
    const day = v => act(async () => { const el = host.querySelector('.calm-day input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })) })
    await day(before)
    expect(host.textContent).not.toContain('Dal tadka')
    await day(y); await act(async () => {})
    await act(async () => { answer({ ...server.day, food: [{ id: 'old', slot: 'lunch', name: 'Yesterday poha', kcal: 1 }] }) })
    expect(host.textContent).toContain('Dal tadka')
    expect(host.textContent).not.toContain('Yesterday poha')
  })
  it('M5: with no connection the day still opens, takes water, and sends it when back', async () => {
    await mount({ id: 'u1', name: 'Ann' })
    server.off = true
    await act(async () => { button('+ glass').click() }); await act(async () => {})
    expect(host.textContent).toContain('kept on this phone')
    expect(host.textContent).toContain('Water, 1 l')
    server.off = false; calls.length = 0
    await act(async () => { window.dispatchEvent(new Event('online')) }); await act(async () => {}); await act(async () => {})
    expect(calls.filter(c => c[0] === '/api/diary/water')).toHaveLength(1)
    expect(server.day.water).toBe(1000)
    expect(host.textContent).not.toContain('kept on this phone')
  })
})
