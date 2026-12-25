// @vitest-environment happy-dom
// The first setup, screen by screen: one question each, nothing sent until it is needed, and what a
// phone without a connection or a server that says no leads to.
import React, { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { DEF, useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { cleanSetup, workOut } from '../../../api/setup.js'

const server = vi.hoisted(() => ({ calls: [], state: 'new', answers: null, fail: null }))
vi.mock('../lib/api.js', () => ({ IS_ANDROID: false, api: vi.fn(async (path, o) => {
  const body = o?.body ? JSON.parse(o.body) : undefined
  server.calls.push([path, body])
  if (server.fail) throw server.fail
  if (path === '/api/setup' && !o) return { state: server.state, answers: server.answers }
  if (path === '/api/setup/skip') return { ok: true }
  const c = cleanSetup(body.answers)
  if (c.error) throw Object.assign(new Error(c.error), { status: 400, data: c })
  return workOut(c.answers)
}) }))
import Setup, { forgetDraft } from './Setup.jsx'

let host, root, was, at
const Where = () => { const l = useLocation(); at = l.pathname + l.search; return null }
const settle = () => act(async () => { await new Promise(r => setTimeout(r, 0)) })
const show = async (S = {}, from = '/setup') => {
  useStore.setState({ S: { ...JSON.parse(JSON.stringify(DEF)), ...S }, user: { id: 'u1', name: 'Ann' }, ready: true })
  await act(async () => { root.render(<MemoryRouter initialEntries={[from]}><Where /><Routes><Route path="/setup" element={<Setup />} /><Route path="*" element={<i />} /></Routes></MemoryRouter>) })
  await settle()
}
const text = () => host.textContent
const button = l => [...host.querySelectorAll('button')].find(b => b.textContent.trim() === l || b.querySelector('span')?.textContent === l)
const press = async l => { expect(button(l), l).toBeTruthy(); await act(async () => button(l).click()); await settle() }
const go = () => press(host.querySelector('.calm-do').textContent)
const field = l => [...host.querySelectorAll('.calm-field')].find(x => x.querySelector('span').textContent === l).querySelector('input,select')
const put = async (l, v) => { const f = field(l); await act(async () => { Object.getOwnPropertyDescriptor(Object.getPrototypeOf(f), 'value').set.call(f, v); f.dispatchEvent(new Event(f.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })) }) }
const write = async (l, v) => { const f = host.querySelector(`[aria-label="${l}"]`); await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(f, v); f.dispatchEvent(new Event('input', { bubbles: true })) }) }
const about = async () => { await put('Sex', 'male'); await put('Date of birth', '1994-03-12'); await put('Height', '172'); await put('Weight', '78') }
const toHealth = async () => {
  await press('Lose fat'); await go(); await press('No old data'); await go(); await about(); await go()
  await put('Where', 'full'); await put('Experience', 'regular'); await put('Job', 'desk'); await go()
  await press('None'); await go(); await press('None'); await go(); await press('Halal'); await go()
}
beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true; window.scrollTo = vi.fn()
  was = useStore.getState(); Object.assign(server, { calls: [], state: 'new', answers: null, fail: null }); forgetDraft()
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host)
})
afterEach(() => { act(() => root.unmount()); host.remove(); useStore.setState({ S: was.S, user: was.user, ready: was.ready }); useUI.setState({ sheets: [], toastMsg: null }) })

describe('the first setup', () => {
  it('all nine screens to a target, one title and one button each', async () => {
    await show()
    expect(host.querySelector('.calm-do').disabled).toBe(true)
    await press('Lose fat')
    const titles = []
    const one = () => { titles.push(host.querySelector('h1').textContent); expect(host.querySelectorAll('.calm-do')).toHaveLength(1); expect(host.querySelector('svg, .card')).toBeNull() }
    one(); await go(); expect(host.querySelector('.calm-do').disabled).toBe(true); await press('No old data'); one(); await go(); one()
    expect(field('Sex').value).toBe(''); expect(host.querySelector('.calm-do').disabled).toBe(true)
    await about(); await go(); one()
    await put('Where', 'full'); await put('Experience', 'regular'); await put('Job', 'desk'); await go(); one()
    await press('Knee'); await go(); one()
    expect(host.querySelector('.calm-do').disabled).toBe(true); await press('None'); expect(host.querySelector('.calm-do').disabled).toBe(false)
    await press('Nuts'); expect(button('None').getAttribute('aria-pressed')).toBe('false')
    await press('Something else'); expect(host.querySelector('.calm-do').disabled).toBe(true); await write('What are you allergic to?', 'kiwi'); await go(); one()
    await press('Halal'); await go(); one()
    expect(server.calls.map(c => c[0])).toEqual(['/api/setup'])
    await press('None of these'); await go(); one()
    expect(titles).toEqual(['What do you want to achieve?', 'Do you have old data?', 'About you', 'Workout preference', 'Any injuries?', 'Any allergies?', 'Dietary preference', 'Do any of these apply?', 'Your target to lose fat'])
    expect(host.querySelector('.calm-num').textContent).toBe('1,940')
    await press('Start')
    expect(server.calls.at(-1)).toEqual(['/api/setup', { answers: expect.objectContaining({ goal: 'lose', injuries: ['knee'], allergies: ['nuts', 'other'], allergyNote: 'kiwi', diet: 'halal', weightKg: 78 }) }])
    expect(at).toBe('/home'); expect(useStore.getState().S.bodyweight.at(-1).w).toBe(78)
  })
  it('Back goes one question back and keeps the answers', async () => {
    await show(); await press('Build muscle'); await go(); expect(at).toBe('/setup?q=2')
    await press('Back'); expect(host.querySelector('h1').textContent).toMatch(/achieve/); expect(button('Build muscle').getAttribute('aria-pressed')).toBe('true')
  })
  it('"No old data" tapped by mistake can be taken back, with and without data', async () => {
    await show({ workouts: [{ id: 'w', d: '2026-12-01', entries: [] }] }); await press('Lose fat'); await go()
    const off = () => host.querySelector('.calm-do').disabled
    expect(off()).toBe(false); await press('No old data'); expect(off()).toBe(false); await press('No old data'); expect(off()).toBe(false)
    await act(async () => useStore.setState(s => ({ S: { ...s.S, workouts: [] } }))); forgetDraft(); act(() => root.unmount()); root = createRoot(host)
    await show(); await press('Lose fat'); await go(); expect(off()).toBe(true); await press('No old data'); await press('No old data'); expect(off()).toBe(true)
  })
  it('an address further on than the answers opens the first one missing', async () => {
    await show({}, '/setup?q=9'); expect(host.querySelector('h1').textContent).toMatch(/achieve/)
  })
  it('Skip says so to the server and goes to Today', async () => {
    await show(); await press('Skip'); expect(server.calls.at(-1)[0]).toBe('/api/setup/skip'); expect(at).toBe('/home')
  })
  it('under 18 stops there', async () => {
    await show(); await press('Lose fat'); await go(); await press('No old data'); await go(); await about(); await put('Date of birth', new Date().getFullYear() - 16 + '-01-01')
    expect(host.querySelector('[role=alert]').textContent).toMatch(/18 or over/); expect(host.querySelector('.calm-do').disabled).toBe(true)
  })
  it('a health answer: no cut until the doctor is fine with it. Eating disorder: no number at all', async () => {
    await show(); await toHealth(); await press('Diabetes'); await go()
    expect(host.querySelector('.calm-num').textContent).toBe('2,340'); expect(text()).toMatch(/won't cut your calories/); expect(text()).toMatch(/see a doctor before you start/)
    await press('Back'); expect(button('Pregnant or breastfeeding')).toBeFalsy()   // he said male
    await press('My doctor is fine with my goal'); await go(); expect(host.querySelector('.calm-num').textContent).toBe('1,940')
    await press('Back'); await press('Eating disorder, now or before'); expect(button('My doctor is fine with my goal')).toBeFalsy(); await go()
    expect(host.querySelector('.calm-num')).toBeNull(); expect(text()).toContain('No calorie target'); expect(text()).toMatch(/GP/)
  })
  it('a body fat goal: its own question, a tape for who does not know, and the weight it stands for', async () => {
    await show({ measurements: [{ d: '2026-12-01', waist: 92, neck: 38 }] }); await press('Reach a body fat %')
    const row = field('To what?'); expect(document.activeElement).toBe(row); expect(row.closest('label').previousElementSibling).toBe(button('Reach a body fat %')); expect(host.querySelector('.calm-do').disabled).toBe(true)
    await put('To what?', '9'); expect(host.querySelector('[role=alert]').textContent).toMatch(/no lower than 10%/); expect(host.querySelector('.calm-do').disabled).toBe(true)
    await put('To what?', '18'); expect(host.querySelector('[role=alert]')).toBeNull(); await go(); await press('No old data'); await go(); await about(); await go()
    expect(host.querySelector('h1').textContent).toBe('Body fat'); expect(field('Goal').value).toBe('18'); expect(host.querySelector('.calm-do').disabled).toBe(true)
    await press('Measure it with a tape'); expect(field('Waist').value).toBe('36.2'); expect(Number(field('Now').value)).toBeGreaterThan(18)
    await put('Now', '25'); expect(text()).toContain('About 6.7 kg of fat to lose, to about 71 kg.'); await go()
    await put('Where', 'full'); await put('Experience', 'regular'); await put('Job', 'desk'); await go(); await press('None'); await go(); await press('None'); await go(); await press('Halal'); await go(); await press('None of these'); await go()
    expect(text()).toContain('Your target to reach 18% body fat'); expect(host.querySelector('.calm-num').textContent).toBe('1,940'); expect(text()).toContain('about 19 weeks')
    await press('Start'); expect(server.calls.at(-1)[1].answers.fat).toEqual({ now: 25, goal: 18 }); expect(useStore.getState().S.targetW).toBe(71.3)
  })
  it('several goals: picked and taken back, one line for what they do together, and sent as picked', async () => {
    await show(); await press('Build muscle'); await press('Lose fat'); expect(text()).toContain('A small cut, so you lose fat while you build muscle.')
    await press('Get stronger'); expect(text()).toContain('Get stronger doesn\'t change your calories.')
    await press('Build muscle'); expect(button('Build muscle').getAttribute('aria-pressed')).toBe('false'); expect(text()).toContain('keep your muscle. Get stronger'); await press('Build muscle')
    await go(); await press('No old data'); await go(); await about(); await go(); await put('Where', 'full'); await put('Experience', 'regular'); await put('Job', 'desk'); await go()
    for (const x of ['None', 'None', 'Halal', 'None of these']) { await press(x); await go() }
    expect(text()).toContain('Your target to lose fat and build muscle'); expect(host.querySelector('.calm-num').textContent).toBe('2,220')
    await press('Start'); expect(server.calls.at(-1)[1].answers).toMatchObject({ goal: 'recomp', goals: ['lose', 'gain', 'strength'] })
  })
  it('weigh-ins that are here already count as old data', async () => {
    await show({ bodyweight: [{ d: '2026-09-05', w: 82.4 }, { d: '2026-09-12', w: 81 }], measurements: [{ d: '2026-09-12', waist: 86 }] }); await press('Lose fat'); await go()
    expect(text()).toContain('In Fitrix now: 2 weigh-ins, 1 day of measurements.'); expect(host.querySelector('.calm-do').disabled).toBe(false)
  })
  it('no answer from the server at the end: the answers stay and Try again works', async () => {
    await show(); await toHealth(); await press('None of these'); server.fail = new Error('no network'); await go()
    expect(text()).toMatch(/Your answers are still here/); expect(host.querySelector('.calm-do').disabled).toBe(true)
    server.fail = null; await press('Try again'); expect(host.querySelector('.calm-num').textContent).toBe('1,940')
    server.fail = new Error('no network'); await press('Start'); expect(at).toBe('/setup?q=9'); expect(useStore.getState().S.bodyweight).toHaveLength(0)
  })
  it('opened again: the answers are there, the weight is the last weigh-in, and pounds stay pounds', async () => {
    server.state = 'done'; server.answers = cleanSetup({ goal: 'gain', sex: 'female', dob: '1990-01-01', heightCm: 160, weightKg: 60, days: 4, minutes: 45, place: 'home', experience: 'new', job: 'feet', injuries: [], allergies: [], diet: 'veg', meals: 4, dislikes: '', health: [] }).answers
    await show({ unit: 'lb', bodyweight: [{ d: '2026-12-01', w: 143.3 }] })
    expect(button('Skip')).toBeFalsy(); expect(button('Build muscle').getAttribute('aria-pressed')).toBe('true')
    await go(); await go(); expect(field('Weight').value).toBe('65'); expect(field('Sex').value).toBe('female')
    for (let n = 0; n < 6; n++) await go()
    await press('Start'); expect(useStore.getState().S.bodyweight).toHaveLength(1)
  })
  it('Back after it was finished goes to Today, not into the last question', async () => {
    server.state = 'done'; server.answers = {}; await show({}, '/setup?q=8'); expect(at).toBe('/home')
  })
  it('cannot be read at first: says so, with a way out', async () => {
    server.fail = new Error('no network'); await show(); expect(host.querySelector('[role=alert]').textContent).toMatch(/could not be reached/)
    server.fail = null; await press('Try again'); expect(host.querySelector('h1').textContent).toMatch(/achieve/)
  })
})
