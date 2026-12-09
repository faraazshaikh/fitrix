// @vitest-environment happy-dom
import React, { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRoot } from 'react-dom/client'
import { useStore } from '../store/useStore.js'
import { todayISO } from '../lib/format.js'
import Home from './Home.jsx'

const sheets = vi.hoisted(() => ({
  starterPlanSheet: vi.fn(), bwSheet: vi.fn(), goalSheet: vi.fn(), dayOverrideSheet: vi.fn(),
  calendarSheet: vi.fn(), startFlow: vi.fn(), bwDeltaColor: () => '', weighInsSheet: vi.fn(),
}))
vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn() }))
vi.mock('../sheets.jsx', () => sheets)

let host, root
beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  sheets.goalSheet.mockClear()
})
afterEach(() => { act(() => root.unmount()); host.remove() })

const mountWith = targetW => {
  useStore.setState(s => ({
    S: {
      ...s.S, routines: [], workouts: [], dayPlan: {}, week: {}, active: null, showWeightCard: true, targetW,
      bodyweight: [{ d: todayISO(), w: 80, t: Date.now() }],
    },
    user: null,
  }))
  act(() => root.render(<Home />))
}

describe('Home body-weight card goal', () => {
  it('says the goal once, on a line that opens the goal sheet', () => {
    mountWith(75)
    const line = host.querySelector('.bw-goal-line')
    expect(line.textContent).toContain('75')
    expect(host.querySelector('.bw-goal')).toBeNull()   // no second goal button below the chart
    act(() => { line.click() })
    expect(sheets.goalSheet).toHaveBeenCalledTimes(1)
  })

  it('offers a Goal button only while there is no goal', () => {
    mountWith(null)
    expect(host.querySelector('.bw-goal-line')).toBeNull()
    const btn = host.querySelector('.bw-goal')
    expect(btn).toBeTruthy()
    act(() => { btn.click() })
    expect(sheets.goalSheet).toHaveBeenCalledTimes(1)
  })
})
