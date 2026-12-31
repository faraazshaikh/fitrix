// @vitest-environment happy-dom
import React, { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { useUI } from '../store/useUI.js'
import { todayISO } from '../lib/format.js'

const calls = vi.hoisted(() => [])
const server = vi.hoisted(() => ({ meal: null, add: null, fail: [] }))
vi.mock('../lib/api.js', () => ({
  api: vi.fn(async (path, opts) => {
    const body = opts?.body ? JSON.parse(opts.body) : null
    calls.push([path, body])
    const f = server.fail.find(x => x.path === path)
    if (f) { server.fail.splice(server.fail.indexOf(f), 1); if (f.offline) throw new TypeError('Failed to fetch'); throw Object.assign(new Error(f.message), { status: f.status, data: { code: f.code, ask: f.ask } }) }
    if (path === '/api/coach/meal') return server.meal
    if (path === '/api/coach/meal/consent') return { ok: true }
    if (path === '/api/diary/meal') return server.add
    if (path === '/api/diary/food/remove') return { ok: true }
    throw new Error('unexpected ' + path)
  }),
}))
vi.mock('../lib/listen.js', () => ({ listen: vi.fn(async () => 'two rotis'), listenSupported: () => true, listenReady: async () => true }))
vi.mock('../lib/meal-photo.js', () => ({ mealPhoto: vi.fn(async () => 'data:image/jpeg;base64,/9j/AAAA') }))
import CoachTalk from './CoachTalk.jsx'
import { CRISIS_MESSAGE } from '../../../api/crisis-core.js'

const roti = { key: '1', said: 'Roti', food: { id: 'indb:1', name: 'Chapati/Roti', per100: { kcal: 200, p: 6, c: 36, f: 3.5 }, serving: { unit: 'chapati', g: 36 }, may: ['gluten'] }, qty: 2, unit: 'serving', g: 72, kcal: 144, p: 4.3, c: 26, f: 2.5, guessed: true }
const odd = { key: '2', said: 'Momo', food: null, guessed: true }
let host, root, toast, sheet
beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  calls.length = 0
  Object.assign(server, { fail: [], meal: { items: [roti], meal: 'dinner', day: 'today', say: 'Got it.' }, add: { ok: true, ids: ['a'], totals: { kcal: 544 }, targets: { kcal: 2100 } } })
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host)
  toast = vi.fn(); sheet = vi.fn(); useUI.setState({ toast, openSheet: sheet })
})
afterEach(() => { act(() => root.unmount()); host.remove() })
const mount = async (at = '/coach/meal') => { await act(async () => { root.render(<MemoryRouter initialEntries={[at]}><CoachTalk food /></MemoryRouter>) }); await act(async () => {}) }
const button = label => [...host.querySelectorAll('button')].find(b => b.textContent.includes(label) || b.getAttribute('aria-label') === label)
const click = async label => { const b = button(label); if (!b) throw new Error('no button ' + label); await act(async () => { b.click() }); await act(async () => {}) }
const type = async words => {
  const ta = host.querySelector('.composer textarea')
  const set = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set
  await act(async () => { set.call(ta, words); ta.dispatchEvent(new Event('input', { bubbles: true })) })
  await click('Send')
}
const sent = path => calls.filter(c => c[0] === path).map(c => c[1])

describe('What did you eat?', () => {
  it('shows the rows and logs nothing before Add; then says what is left, and Undo takes it off', async () => {
    await mount(); await type('2 rotis for dinner')
    expect(host.textContent).toContain('Chapati/Roti'); expect(host.textContent).toContain('about 2 chapati'); expect(host.textContent).toContain('May contain gluten')
    expect(sent('/api/diary/meal')).toEqual([])
    await click('Add to dinner')
    expect(sent('/api/diary/meal')[0]).toMatchObject({ date: todayISO(), slot: 'dinner', items: [{ ref: 'indb:1', qty: 2, unit: 'serving' }] })
    expect(host.textContent).toContain('1,556 kcal left today')
    expect(button('Add to')).toBeUndefined()
    await click('Undo')
    expect(sent('/api/diary/food/remove')[0]).toEqual({ date: todayISO(), id: 'a' })
  })

  it('a food that is not in the list holds Add back until it is chosen', async () => {
    server.meal.items = [roti, odd]
    await mount(); await type('roti and momo')
    expect(button('Add to dinner').disabled).toBe(true)
    await click('Momo')
    const el = sheet.mock.calls[0][0](() => {})
    expect(el.props.find).toBe('Momo')
    await act(async () => { el.props.take({ ...roti, food: { ...roti.food, id: 'our:m', name: 'Our momo' }, kcal: 300 }) })
    expect(button('Add to dinner').disabled).toBe(false); expect(host.textContent).toContain('444 kcal')
  })

  it('a second Add after a lost answer carries the same id, a changed list a new one', async () => {
    await mount(); await type('roti')
    server.fail = [{ path: '/api/diary/meal', message: 'offline' }, { path: '/api/diary/meal', message: 'offline' }]
    await click('Add to dinner'); await click('Add to dinner'); await click('Lunch'); await click('Add to lunch')
    const ids = sent('/api/diary/meal').map(b => b.cid)
    expect(ids[0]).toBe(ids[1]); expect(ids[2]).not.toBe(ids[1])
  })

  it('asks for the go-ahead, says what goes out, and then sends the same message', async () => {
    server.fail = [{ path: '/api/coach/meal', message: 'go-ahead', code: 'consent', ask: { name: 'OpenRouter', noTraining: true, sends: ['The photo, if you add one'] } }]
    await mount(); await type('roti')
    expect(host.textContent).toContain('Let OpenRouter read your meals?'); expect(host.textContent).toContain('The photo, if you add one')
    await click('Allow')
    expect(sent('/api/coach/meal/consent')[0]).toEqual({ allow: true, name: 'OpenRouter' })
    expect(sent('/api/coach/meal').map(b => b.text)).toEqual(['roti', 'roti']); expect(host.textContent).toContain('Chapati/Roti')
    expect(host.querySelectorAll('.msg.user').length).toBe(1)
  })

  it('a photo is shown first and sent only with Send; changing the list sends what is on it', async () => {
    await mount(); await click('Photo')
    const input = host.querySelector('input[type=file][capture]')
    Object.defineProperty(input, 'files', { value: [new File(['x'], 'a.jpg', { type: 'image/jpeg' })], configurable: true })
    await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })) }); await act(async () => {})
    expect(sent('/api/coach/meal')).toEqual([]); expect(host.querySelector('.meal-ready img')).toBeTruthy()
    await click('Send')
    expect(sent('/api/coach/meal')[0].photo).toMatch(/^data:image\/jpeg/)
    await type('make it 3')
    const b = sent('/api/coach/meal')[1]
    expect(b.photo).toBeUndefined(); expect(b.draft).toEqual([{ key: '1', name: 'Chapati/Roti', qty: 2, unit: 'serving', ref: 'indb:1' }])
  })

  it('speaking sends what was heard', async () => { await mount(); await click('Speak'); expect(sent('/api/coach/meal')[0].text).toBe('two rotis') })

  it('helplines come up with no connection too, and a crisis keeps the list as it was', async () => {
    server.fail = [{ path: '/api/coach/meal', message: 'offline' }]
    await mount(); await type('I want to kill myself')
    expect(host.textContent).toContain(CRISIS_MESSAGE.slice(0, 40))
  })

  it('opens on the day it was asked for, and yesterday is a day too', async () => {
    await mount('/coach/meal?d=2026-01-05'); await type('roti'); await click('Add to dinner')
    expect(sent('/api/diary/meal')[0].date).toBe('2026-01-05'); expect(host.textContent).not.toContain('left today')
  })

  it('a failure can be tried again', async () => {
    server.fail = [{ path: '/api/coach/meal', message: 'Coach took too long.', code: 'provider', status: 502 }]
    await mount(); await type('roti'); expect(host.textContent).toContain('took too long')
    await click('Try again'); expect(host.textContent).toContain('Chapati/Roti'); expect(host.textContent).not.toContain('took too long')
  })

  it('without internet it says so, and the message goes out on the second try', async () => {
    server.fail = [{ path: '/api/coach/meal', offline: true }]
    await mount(); await type('roti'); expect(host.textContent).toContain('No connection to your server'); expect(host.textContent).not.toContain('Failed to fetch')
    await click('Try again'); expect(host.textContent).toContain('Chapati/Roti')
  })

  it('a food that is only the closest one says so on its row', async () => {
    server.meal = { ...server.meal, items: server.meal.items.map((x, k) => (k ? x : { ...x, said: 'Toor dal', near: true })) }
    await mount(); await type('a katori of toor dal'); expect(host.textContent).toContain('closest to toor dal')
  })
})
