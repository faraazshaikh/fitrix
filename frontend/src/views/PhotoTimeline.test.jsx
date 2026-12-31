// @vitest-environment happy-dom
import React, { act } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { DEF, useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
vi.mock('../components/CustomMedia.jsx', async orig => ({ ...(await orig()), useMediaUrl: f => ({ url: f ? 'blob:' + f.hash.slice(-2) : null, status: f ? 'ready' : 'none' }), MediaView: ({ m }) => <i data-photo={m.hash.slice(-2)} /> }))
import PhotoTimeline, { AngleSorter } from './PhotoTimeline.jsx'
import { angleOf } from '../lib/photo-angles.js'

const h = n => String(n).padStart(64, '0')
const m = n => ({ kind: 'image', hash: h(n), mime: 'image/webp', size: 9, width: 3, height: 4, at: 1 })
const days = ['2024-01-06', '2025-06-07', '2026-03-07', '2026-09-12']
const state = () => {
  const S = { ...JSON.parse(JSON.stringify(DEF)), dayPhotos: {}, photoAngles: {}, bodyweight: [{ d: '2024-01-06', w: 90 }, { d: '2025-06-07', w: 76 }, { d: '2026-09-12', w: 81 }] }
  days.forEach((d, i) => ['front', 'side'].forEach((a, j) => { const n = 10 * (i + 1) + j; S.dayPhotos[h(n)] = { d, m: m(n), _ts: n }; S.photoAngles[h(n)] = { a, _ts: 1 } }))
  S.dayPhotos[h(99)] = { d: '2026-09-12', m: m(99), _ts: 99 }
  return S
}
let host, root, was, path
const Where = () => { path = useLocation().pathname; return null }
const show = async S => { useStore.setState({ S, user: { id: 'u' }, ready: true }); await act(async () => root.render(<MemoryRouter><Where /><PhotoTimeline /></MemoryRouter>)) }
const b = w => [...host.querySelectorAll('button')].find(x => x.textContent.trim().startsWith(w))
const click = x => act(async () => x.click())
const input = () => host.querySelector('input[type=range]')
const key = k => act(async () => input().dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })))
const drag = v => act(async () => { input().dispatchEvent(new Event('pointerdown', { bubbles: true })); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input(), v); input().dispatchEvent(new Event('input', { bubbles: true })); input().dispatchEvent(new Event('change', { bubbles: true })) })
beforeEach(() => { globalThis.IS_REACT_ACT_ENVIRONMENT = true; localStorage.clear(); was = useStore.getState(); host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host) })
afterEach(() => { act(() => root.unmount()); host.remove(); useStore.setState({ S: was.S, user: was.user, ready: was.ready }); useUI.setState({ sheets: [] }) })

it('opens on the newest photo, and a drag takes photo, date and weight along', async () => {
  await show(state())
  expect(host.querySelector('h1').textContent).toBe('81 kg'); expect(host.textContent).toContain('12 Sept 2026'.replace('Sept', new Date('2026-09-12').toLocaleDateString('en-GB', { month: 'short' }))); expect(host.textContent).toContain('Down 9 kg since')
  await drag('0'); expect(host.querySelector('h1').textContent).toBe('90 kg'); expect(host.textContent).not.toContain('since'); expect(b('Compare with').disabled).toBe(true)
  await key('ArrowRight'); expect(host.querySelector('h1').textContent).toBe('76 kg')
  await key('ArrowRight'); expect(host.querySelector('h1').textContent).toBe('7 Mar 2026')   // no weigh-in within a week: no number made up
})
it('another angle or range stays at that time; compare opens the first against this one', async () => {
  await show(state()); await key('ArrowLeft'); await key('ArrowLeft')
  expect(host.querySelector('.tl-stage').getAttribute('aria-label')).toContain('7 Jun 2025')
  await click(b('Side')); expect(b('Side').getAttribute('aria-pressed')).toBe('true'); expect(host.querySelector('.tl-stage').getAttribute('aria-label')).toContain('7 Jun 2025')
  expect(b('Back')).toBeFalsy(); expect(b('Other side')).toBeFalsy()
  await click(b('Compare with')); expect(useUI.getState().sheets).toHaveLength(1)
  await click(b('6 months')); expect(host.querySelector('.tl-stage').getAttribute('aria-label')).toContain('2026')
  await click(b('Close')); expect(path).toBe('/progress-photos')
})
it('the weight can be hidden, and stays hidden', async () => {
  await show(state()); await click(b('Hide weight')); expect(host.textContent).not.toContain('kg')
  act(() => root.unmount()); root = createRoot(host); await show(state()); expect(host.textContent).not.toContain('kg'); expect(b('Show weight')).toBeTruthy()
})
it('nothing sorted yet: one photo a day and no angle words; none at all says so', async () => {
  await show({ ...state(), photoAngles: {} }); expect(host.textContent).toContain('Sort 9'); expect(b('Side')).toBeFalsy(); expect(input()).toBeTruthy()
  await show({ ...state(), dayPhotos: {} }); expect(host.textContent).toContain('No photos yet')
})
it('the sorter goes from photo to photo and closes at the end', async () => {
  const S = state(), close = vi.fn(); useStore.setState({ S: { ...S, photoAngles: {} } })
  const two = [10, 11].map(n => ({ key: 'k' + n, d: days[0], m: m(n) }))
  await act(async () => root.render(<AngleSorter photos={two} close={close} />)); expect(host.textContent).toContain('1 of 2')
  await click(b('Front')); expect(angleOf(useStore.getState().S, h(10))).toBe('front'); expect(host.textContent).toContain('2 of 2')
  await click([...host.querySelectorAll('.tl-back')][0]); expect(host.textContent).toContain('1 of 2'); await click(b('Skip')); await click(b('Skip')); expect(close).toHaveBeenCalled(); expect(angleOf(useStore.getState().S, h(11))).toBeNull()
})
