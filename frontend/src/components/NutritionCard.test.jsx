// @vitest-environment happy-dom
import React, { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRoot } from 'react-dom/client'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { todayISO } from '../lib/format.js'

const calls = vi.hoisted(() => [])
const server = vi.hoisted(() => ({ plan: null, ticks: {}, refuse: false }))
vi.mock('../lib/api.js', () => ({
  api: vi.fn(async (path, opts) => {
    calls.push([path, opts && opts.body ? JSON.parse(opts.body) : null])
    if (path === '/api/nutrition') return { plan: server.plan, ticks: server.ticks }
    if (path === '/api/nutrition/tick') {
      if (server.refuse) { const e = new Error('that day cannot be changed'); e.status = 400; throw e }
      const b = JSON.parse(opts.body)
      const set = new Set(server.ticks[b.date] || [])
      const st = { ...((server.statuses || {})[b.date] || {}) }
      const status = 'status' in b ? b.status : b.eaten ? 'ate' : null
      if (status === 'ate') set.add(b.mealId); else set.delete(b.mealId)
      if (status === 'swap' || status === 'skip') st[b.mealId] = status; else delete st[b.mealId]
      server.ticks = { ...server.ticks, [b.date]: [...set] }
      server.statuses = { ...(server.statuses || {}), [b.date]: st }
      return { ok: true, ticks: server.ticks, statuses: server.statuses }
    }
    throw new Error('unexpected ' + path)
  }),
}))
import NutritionCard from './NutritionCard.jsx'

const plan = () => ({
  by: 'Tara', note: 'No peanuts', targets: { kcal: 2150, protein: 126, carbs: 240, fat: 70 },
  meals: [{ id: 'm1', name: 'Breakfast', time: '08:00', items: ['oats', 'banana'] }, { id: 'm2', name: 'Dinner', items: ['dal', 'rice'], kcal: 600 }],
})
let host, root
beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  calls.length = 0
  server.plan = plan(); server.ticks = {}; server.statuses = {}; server.refuse = false
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host)
  useUI.setState({ toast: vi.fn() })
})
afterEach(() => { act(() => root.unmount()); host.remove() })

const mount = async user => {
  useStore.setState({ user })
  await act(async () => { root.render(<NutritionCard />) })
  await act(async () => {})
}
const meals = () => [...host.querySelectorAll('.nutrition-meal')]

describe('the trainee\'s nutrition card', () => {
  it('shows nothing, and asks nothing, without a profile', async () => {
    await mount(null)
    expect(host.textContent).toBe('')
    expect(calls).toEqual([])
  })

  it('shows nothing when there is no plan', async () => {
    server.plan = null
    await mount({ id: 'u1', name: 'Ann' })
    expect(host.textContent).toBe('')
  })

  it('shows the targets, the trainer\'s note and the meals', async () => {
    await mount({ id: 'u1', name: 'Ann' })
    expect(host.textContent).toContain('2,150 kcal')
    expect(host.textContent).toContain('protein 126 g')
    expect(host.textContent).toContain('No peanuts')
    expect(host.textContent).toContain('From Tara')
    expect(host.textContent).toContain('0 of 2 meals today')
    expect(meals().map(b => b.getAttribute('aria-pressed'))).toEqual(['false', 'false'])
    expect(host.textContent).toContain('oats, banana')
    expect(host.textContent).toContain('600 kcal')
  })

  it('ticks a meal for today and shows the server\'s answer', async () => {
    await mount({ id: 'u1', name: 'Ann' })
    await act(async () => { meals()[0].click() })
    expect(calls.at(-1)).toEqual(['/api/nutrition/tick', { date: todayISO(), mealId: 'm1', eaten: true }])
    expect(meals()[0].getAttribute('aria-pressed')).toBe('true')
    expect(host.textContent).toContain('1 of 2 meals today')
    await act(async () => { meals()[0].click() })
    expect(calls.at(-1)[1].eaten).toBe(false)
    expect(host.textContent).toContain('0 of 2 meals today')
  })

  it('marks every meal still open as eaten, then hides the button', async () => {
    await mount({ id: 'u1', name: 'Ann' })
    const all = [...host.querySelectorAll('button')].find(b => b.textContent === 'Mark all eaten')
    await act(async () => { all.click() })
    expect(meals().map(b => b.getAttribute('aria-pressed'))).toEqual(['true', 'true'])
    expect([...host.querySelectorAll('button')].some(b => b.textContent === 'Mark all eaten')).toBe(false)
  })

  it('does not look ticked when the server refuses', async () => {
    await mount({ id: 'u1', name: 'Ann' })
    server.refuse = true
    await act(async () => { meals()[0].click() })
    expect(meals()[0].getAttribute('aria-pressed')).toBe('false')
    expect(useUI.getState().toast).toHaveBeenCalledWith('that day cannot be changed')
  })

  it('marks a meal swapped or skipped, and a second tap clears it', async () => {
    await mount({ id: 'u1' })
    const btn = label => [...host.querySelectorAll('button')].filter(b => b.textContent === label)
    await act(async () => { btn('Swapped')[0].click() })
    expect(calls.at(-1)).toEqual(['/api/nutrition/tick', { date: todayISO(), mealId: 'm1', status: 'swap' }])
    expect(host.textContent).toContain('swapped')
    expect(btn('Swapped')[0].getAttribute('aria-pressed')).toBe('true')
    await act(async () => { btn('Skipped')[1].click() })
    expect(host.textContent).toContain('skipped')
    expect([...host.querySelectorAll('button')].some(b => b.textContent === 'Mark all eaten')).toBe(false)
    await act(async () => { btn('Swapped')[0].click() })
    expect(calls.at(-1)[1].status).toBe(null)
    expect(host.textContent).not.toContain('swapped')
  })
})
