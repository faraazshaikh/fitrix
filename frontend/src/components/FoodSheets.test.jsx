// @vitest-environment happy-dom
// The food sheets, each opened and used once in a real Modals. 24 Dec 2026: "Work it out for me" read a
// list that had been deleted by mistake, and took the whole app with it: a white page.
import React, { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRoot } from 'react-dom/client'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'

const server = vi.hoisted(() => ({ calls: [], answer: null }))
vi.mock('../lib/api.js', async importOriginal => ({ ...(await importOriginal()), api: vi.fn(async (path, opts) => { const body = opts?.body ? JSON.parse(opts.body) : null; server.calls.push([path, body]); return server.answer(path, body) }) }))
import Modals from './Modals.jsx'
import { EntrySheet, TargetsSheet, dietAddSheet, foodAddSheet } from './FoodSheets.jsx'

const DAL = { id: 'f1', name: 'Dal makhani', per100: { kcal: 74, p: 3.3, c: 8, f: 3.1 }, serving: { unit: 'bowl', g: 353 } }
let host, root
const settle = () => act(async () => { await new Promise(r => setTimeout(r, 0)) })
const sheet = () => document.querySelector('#modal-root')
const button = label => [...sheet().querySelectorAll('button')].find(b => b.textContent.trim().startsWith(label))
const press = async label => { await act(async () => { button(label).click() }); await settle() }
const type = async (input, value) => { await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value); input.dispatchEvent(new Event('input', { bubbles: true })) }); await act(async () => { input.dispatchEvent(new Event('focusout', { bubbles: true })) }) }
const open = async render => { await act(async () => { useUI.getState().openSheet(render) }); await settle() }

beforeEach(async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  window.scrollTo = vi.fn(); localStorage.clear(); server.calls.length = 0
  server.answer = path => (path.startsWith('/api/foods/search') ? { foods: [DAL], recent: [] } : { ok: true })
  useStore.setState({ user: { id: 'u1', name: 'Ann' }, ready: true })
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host)
  await act(async () => { root.render(<Modals />) })
})
afterEach(() => { act(() => { useUI.setState({ sheets: [] }) }); act(() => root.unmount()); host.remove() })

describe('daily targets', () => {
  it('are typed and saved, and the setup works them out', async () => {
    const done = vi.fn(), workOut = vi.fn()
    await open(close => <TargetsSheet current={{ kcal: 2150, p: 130, c: 240, f: 65 }} from={null} done={done} close={close} workOut={workOut} />)
    expect(sheet().textContent).not.toContain('Male')
    await press('Save')
    expect(server.calls.at(-1)).toEqual(['/api/diary/targets', { kcal: 2150, p: 130, c: 240, f: 65, water: 2500 }])
    expect(done).toHaveBeenCalled(); expect(sheet()).toBeNull()
    await open(close => <TargetsSheet current={null} from={null} done={done} close={close} workOut={workOut} />)
    await press('Work it out for me')
    expect(workOut).toHaveBeenCalled(); expect(sheet()).toBeNull()
  })
})

describe('an entry', () => {
  it('says what it is and can be removed', async () => {
    const done = vi.fn()
    await open(close => <EntrySheet entry={{ id: 'e1', name: 'Samosa', kcal: 260, src: 'quick', slot: 'snacks' }} date="2026-12-24" done={done} close={close} />)
    expect(sheet().textContent).toContain('Samosa')
    await press('Remove')
    expect(done).toHaveBeenCalled(); expect(sheet()).toBeNull()
  })
})

describe('adding food', () => {
  it('opens, and Quick add opens from it', async () => {
    await act(async () => { foodAddSheet({ date: '2026-12-24', slot: 'lunch', done: vi.fn() }) }); await settle()
    expect(sheet().textContent).toContain('Add food')
    await press('Quick add')
    expect(sheet().textContent).toContain('Calories')
    await type(sheet().querySelector('input'), 'Samosa')
    expect(button('Add')).toBeTruthy()
  })
  it('says what may hold something this person is allergic to', async () => {
    server.answer = () => ({ foods: [], ours: [{ ...DAL, may: ['nuts', 'dairy'] }], recent: [] })
    await act(async () => { foodAddSheet({ date: '2026-12-24', slot: 'lunch', done: vi.fn() }) }); await settle()
    expect(sheet().textContent).toContain('May contain nuts, dairy')
    await act(async () => sheet().querySelector('.food-row').click()); await settle()
    expect(sheet().textContent).toContain('May contain nuts, dairy. Check the label.')
  })
  it('a meal of my own diet is one tap', async () => {
    server.answer = path => (path.startsWith('/api/foods/search') ? { foods: [], ours: [], recent: [], diet: [{ slot: 'lunch', names: ['Rice', 'Dal'], kcal: 416 }] } : { ok: true, added: 2 })
    const done = vi.fn(); await act(async () => { foodAddSheet({ date: '2026-12-24', slot: 'snacks', done }) }); await settle()
    expect(sheet().textContent).toContain('416 kcal: Rice, Dal')
    await act(async () => sheet().querySelector('.food-row').click()); await settle()
    expect(server.calls.at(-1)).toEqual(['/api/diet/log', { date: '2026-12-24', slot: 'lunch', cid: expect.any(String) }]); expect(done).toHaveBeenCalled(); expect(sheet()).toBeNull()
  })
  it('a food picked for my diet goes there and not into the day', async () => {
    server.answer = () => ({ foods: [], ours: [DAL], recent: [], diet: [{ slot: 'lunch', names: ['Rice'], kcal: 260 }] })
    await act(async () => { dietAddSheet({ slot: 'lunch', done: vi.fn() }) }); await settle()
    expect(sheet().textContent).toContain('Add to my diet'); expect(sheet().textContent).not.toContain('260 kcal')
    await act(async () => sheet().querySelector('.food-row').click()); await settle(); await press('Add to lunch')
    expect(server.calls.at(-1)).toEqual(['/api/diet/item', expect.objectContaining({ slot: 'lunch', ref: DAL.id, cid: expect.any(String) })])
  })
  it('our foods and recipes open too', async () => {
    server.answer = () => ({ foods: [], recipes: [], ours: [] })
    await act(async () => { foodAddSheet({ date: '2026-12-24', slot: 'lunch', done: vi.fn() }) }); await settle()
    await press('Our foods')
    expect(sheet().querySelector('[role=alertdialog]')).toBeNull(); expect(sheet().textContent.length).toBeGreaterThan(20)
  })
})

describe('a sheet that cannot be drawn', () => {
  const Broken = () => { throw new Error('GOALS is not defined') }
  it.each([['any', {}], ['a locked one', { locked: true }]])('says so and closes, and the app stays (%s)', async (_, opts) => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    await act(async () => { useUI.getState().openSheet(() => <Broken />, opts) }); await settle()
    expect(sheet().textContent).toContain('Something went wrong')
    await press('Close')
    expect(sheet()).toBeNull()
    quiet.mockRestore()
  })
})
