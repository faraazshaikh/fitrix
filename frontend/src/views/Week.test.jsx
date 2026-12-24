// @vitest-environment happy-dom
import React, { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'

const calls = vi.hoisted(() => [])
const server = vi.hoisted(() => ({ week: null, partner: null }))
vi.mock('../lib/api.js', () => ({
  api: vi.fn(async (path, opts) => {
    calls.push([path, opts && opts.body ? JSON.parse(opts.body) : null])
    if (path.startsWith('/api/diary/week')) return server.week
    if (path === '/api/partner') return server.partner
    if (path === '/api/diary/checkin') return { ok: true }
    throw new Error('unexpected ' + path)
  }),
}))
import Week from './Week.jsx'

let host, root
beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  calls.length = 0
  server.week = { monday: '2026-12-07', workouts: 3, weight: { avg: 79.7, prev: 80.2, change: -0.5, weighIns: 4 }, daysLogged: 5, kcalAvg: 1850, proteinAvg: 112, waterAvg: 2100, habitsPct: 64, checkin: null, targets: { kcal: 1900, p: 120 } }
  server.partner = { partner: { name: 'Sara', thisWeek: { workouts: 2, weight: null, weightShared: false, daysLogged: 6, kcalAvg: 1500, proteinAvg: 80, waterAvg: null, habitsPct: 70 }, lastWeek: null }, shareWeight: false }
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host)
  useUI.setState({ toast: vi.fn() })
  useStore.setState({ user: { id: 'u1', name: 'Faraaz' } })
})
afterEach(() => { act(() => root.unmount()); host.remove() })

const mount = async () => {
  await act(async () => { root.render(<MemoryRouter><Week /></MemoryRouter>) })
  await act(async () => {})
}

describe('This week', () => {
  it('shows the band\'s weekly averages when they are kept, with how many days each covers', async () => {
    server.week = { ...server.week, health: { steps: 8123, sleep: 412, rhr: 61, rhrEst: true, cal: 420, dist: 5123, spo2: 97, ex: 75, exN: 3, days: { steps: 7, sleep: 6, rhr: 5, cal: 7, dist: 6, spo2: 4, ex: 2 } } }
    await mount()
    const t = host.textContent
    expect(t).toContain('From your band')
    expect(t).toContain('8,123')
    expect(t).toContain('6h 52m')
    expect(t).toContain('(6 of 7 days)')
    expect(t).toContain('~61 bpm')
    expect(t).toContain('420 kcal')
    expect(t).toContain('5.1 km')
    expect(t).toContain('3 \u00b7 75 min')
    expect(t).toContain('97%')
  })

  it('no health card when none are kept', async () => {
    await mount()
    expect(host.textContent).not.toContain('From your band')
  })

  it('shows my week: workouts, weight against last week, food, water, habits', async () => {
    await mount()
    const t = host.textContent
    expect(t).toContain('This week')
    expect(t).toContain('Workouts3')
    expect(t).toContain('-0.5 kg on last week')
    expect(t).toContain('5 of 7 days')
    expect(t).toContain('1,850')
    expect(t).toContain('64%')
  })

  it('shows my partner\'s week without their weight when they keep it private', async () => {
    await mount()
    const card = host.querySelector('.week-partner')
    expect(card.textContent).toContain("Sara's week")
    expect(card.textContent).not.toContain('Weight')
    expect(card.textContent).toContain('keeps their weight private')
  })

  it('saves the check-in with the week\'s Monday', async () => {
    await mount()
    const four = [...host.querySelectorAll('.week-checkin button')].find(b => b.textContent === '4')
    await act(async () => { four.click() })
    const save = [...host.querySelectorAll('button')].find(b => b.textContent === 'Save check-in')
    await act(async () => { save.click() })
    const c = calls.find(x => x[0] === '/api/diary/checkin')
    expect(c[1].energy).toBe(4)
    expect(c[1].monday).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(new Date(c[1].monday + 'T00:00:00Z').getUTCDay()).toBe(1)
  })
})
