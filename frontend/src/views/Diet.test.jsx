// @vitest-environment happy-dom
// My diet on screen, with the server's own rules behind it (api/diet.js).
import React, { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import Modals from '../components/Modals.jsx'
import { addItem, changeItems, dietAdvice, dietItems, removeItem } from '../../../api/diet.js'

const S = vi.hoisted(() => ({ doc: {}, opts: {}, calls: [], fail: null, view: null }))
vi.mock('../lib/api.js', () => ({ IS_ANDROID: false, IS_APPLE: false, api: vi.fn(async (path, o) => {
  const body = o?.body ? JSON.parse(o.body) : undefined; S.calls.push([path, body])
  if (S.fail) throw S.fail
  return S.view(path, body)
}) }))
S.view = (path, body) => {
  if (path === '/api/diet/change') changeItems(S.doc, body.items)
  if (path === '/api/diet/remove') removeItem(S.doc, body.id)
  return { items: dietItems(S.doc), goal: { id: 'lose' }, advice: dietAdvice(S.doc, { targets: { kcal: 1700, p: 100 }, sex: 'male', burn: 2100, ...S.opts }) }
}
import Diet from './Diet.jsx'
let host, root, at, was
const Where = () => { at = useLocation().pathname; return null }
const settle = () => act(async () => { await new Promise(r => setTimeout(r, 0)) })
const show = async () => { useStore.setState({ user: { id: 'u1', name: 'Ann' }, ready: true }); await act(async () => root.render(<MemoryRouter initialEntries={['/diet']}><Where /><Routes><Route path="/diet" element={<><Diet /><Modals /></>} /><Route path="*" element={<i />} /></Routes></MemoryRouter>)); await settle() }
const button = l => [...document.querySelectorAll('button')].filter(b => b.textContent.trim().startsWith(l) || b.getAttribute('aria-label') === l).at(-1)
const press = async l => { expect(button(l), l).toBeTruthy(); await act(async () => button(l).click()); await settle() }
const put = (name, kcal, p, qty, slot = 'lunch') => addItem(S.doc, { slot, qty, unit: 'g' }, { id: name, name, src: 'x', per100: { kcal, p, c: 0, f: 0 } })
beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true; window.scrollTo = vi.fn(); was = useStore.getState(); Object.assign(S, { doc: {}, opts: {}, calls: [], fail: null })
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host)
})
afterEach(() => { act(() => useUI.setState({ sheets: [] })); act(() => root.unmount()); host.remove(); useStore.setState({ user: was.user, ready: was.ready }) })

describe('My diet', () => {
  it('empty: says what it is for, and one button', async () => {
    await show(); expect(host.textContent).toContain('what to cut and what to add'); expect(host.querySelectorAll('.calm-do')).toHaveLength(1); expect(host.querySelector('.diet-say')).toBeNull()
  })
  it('says what to cut, changes it on a tap, and Undo puts it back', async () => {
    put('Rice', 130, 2.7, 700); put('Chicken', 165, 31, 300, 'dinner'); put('Ghee', 900, 0, 60, 'dinner'); await show()
    expect(host.querySelector('h1').textContent).toBe('1,945 a day'); expect(host.textContent).toContain('of 1,700, with 112 of 100 g protein'); expect(host.querySelector('.diet-say h2').textContent).toBe('To lose fat')
    expect([...host.querySelectorAll('h3')].map(x => x.textContent)).toEqual(['Cut']); expect(host.querySelector('svg, .card')).toBeNull()
    await press('Make these changes'); expect(host.textContent).toContain('This fits your goal'); expect(button('Make these changes')).toBeFalsy()
    await act(async () => useUI.getState().toastAction.run()); await settle(); expect(host.querySelector('h1').textContent).toBe('1,945 a day')
  })
  it('a food is tapped to change or remove it', async () => {
    put('Rice', 130, 2.7, 200); await show(); await press('Rice, 200 g, 260 calories'); await press('Remove'); expect(S.calls.at(-1)[0]).toBe('/api/diet/remove'); expect(host.querySelector('h1').textContent).toBe('My diet')
  })
  it('no numbers and no advice for someone Fitrix gives no target', async () => {
    put('Rice', 130, 2.7, 200); S.opts = { limit: 'none' }; await show(); expect(host.textContent).not.toMatch(/260|calorie/); expect(host.textContent).toContain('ask your doctor or a dietitian'); expect(button('Make these')).toBeFalsy()
  })
  it('no goal yet leads to the setup', async () => { put('Rice', 130, 2.7, 200); S.opts = { targets: null }; await show(); await press('Set my goal'); expect(at).toBe('/setup') })
  it('no connection: says so, and Try again', async () => {
    S.fail = new Error('no network'); await show(); expect(host.querySelector('[role=alert]').textContent).toContain('could not be reached'); S.fail = null; await press('Try again'); expect(host.querySelector('h1').textContent).toBe('My diet')
  })
})
