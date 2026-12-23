// @vitest-environment happy-dom
import React, { act } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createRoot } from 'react-dom/client'
import { useUI } from '../store/useUI.js'

const m = vi.hoisted(() => ({ calls: [], data: null, fail: false, confirm: vi.fn() }))
vi.mock('../lib/api.js', () => ({ api: vi.fn(async (path, opts) => {
  const body = opts?.body ? JSON.parse(opts.body) : null
  m.calls.push([path, body])
  if (path === '/api/coach/checkins') return m.data
  if (m.fail) throw new Error('offline')
  if (path === '/api/coach/checkin/settings') return { ok: true, memoryOff: !!body.memoryOff, noCutUntil: body.noCut === false ? null : m.data.noCutUntil }
  if (path === '/api/coach/checkin/delete') return { ok: true }
  throw new Error('unexpected ' + path)
}) }))
vi.mock('../sheets.jsx', () => ({ confirmSheet: (...a) => m.confirm(...a) }))
import CoachMemory from './CoachMemory.jsx'

const item = (id, startedOn, focus) => ({ id, startedOn, status: 'done', verdict: { focus }, turns: [], flags: [] })
let host, root, toast
beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  m.calls.length = 0; m.fail = false; m.confirm.mockReset()
  m.data = { items: [item('a1', '2026-12-20', 'Walk more'), item('b2', '2026-12-13', 'Sleep')], memoryOff: false, noCutUntil: '2099-01-17' }
  toast = vi.fn(); useUI.setState({ toast })
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host)
})
afterEach(() => { act(() => root.unmount()); host.remove() })
const mount = async () => { await act(async () => { root.render(<CoachMemory />) }); await act(async () => {}) }
const button = label => [...host.querySelectorAll('button')].find(b => b.textContent.includes(label) || b.getAttribute('aria-label') === label)
const click = async label => { await act(async () => { button(label).click() }); await act(async () => {}) }

it('nothing kept: nothing shown', async () => {
  m.data = { items: [], memoryOff: false, noCutUntil: null }
  await mount()
  expect(host.textContent).toBe('')
})

it('cuts are allowed again only after a clear yes', async () => {
  await mount()
  expect(host.textContent).toContain('No calorie cuts until')
  await click('Allow again')
  expect(m.calls.some(c => c[0].endsWith('/settings'))).toBe(false)
  await act(async () => { await m.confirm.mock.calls[0][0].onConfirm() })
  expect(m.calls.at(-1)).toEqual(['/api/coach/checkin/settings', { noCut: false }])
  expect(host.textContent).not.toContain('No calorie cuts until')
})

it('a date already past is not shown', async () => {
  m.data.noCutUntil = '2020-01-01'
  await mount()
  expect(host.textContent).not.toContain('No calorie cuts until')
})

it('memory off, one check-in deleted, then all of them', async () => {
  await mount()
  await click('Remember my last check-in')
  expect(m.calls.at(-1)).toEqual(['/api/coach/checkin/settings', { memoryOff: true }])
  await click('Delete the check-in of 20 Dec 2026')
  await act(async () => { await m.confirm.mock.calls[0][0].onConfirm() })
  expect(m.calls.at(-1)).toEqual(['/api/coach/checkin/delete', { id: 'a1' }])
  expect(host.textContent).not.toContain('Walk more'); expect(host.textContent).toContain('Sleep')
  await click('Delete all check-ins')
  await act(async () => { await m.confirm.mock.calls[1][0].onConfirm() })
  expect(m.calls.at(-1)).toEqual(['/api/coach/checkin/delete', { all: true }])
  expect(host.textContent).not.toContain('Sleep')
})

it('no connection: says so and keeps showing what is still there', async () => {
  await mount()
  m.fail = true
  await click('Delete all check-ins')
  await act(async () => { await m.confirm.mock.calls[0][0].onConfirm() })
  expect(toast).toHaveBeenCalledWith('offline')
  expect(host.textContent).toContain('Walk more')
})
