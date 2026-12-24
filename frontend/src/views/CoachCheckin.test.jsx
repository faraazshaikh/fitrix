// @vitest-environment happy-dom
import React, { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'

const calls = vi.hoisted(() => [])
const server = vi.hoisted(() => ({ goal: 'recomp', turn: null, start: null, fail: null }))
vi.mock('../lib/api.js', () => ({
  api: vi.fn(async (path, opts) => {
    const body = opts && opts.body ? JSON.parse(opts.body) : null
    calls.push([path, body])
    if (server.fail && path === server.fail.path) { const e = new Error(server.fail.message); e.data = { code: server.fail.code, ask: server.fail.ask }; throw e }
    if (path === '/api/coach/checkin/consent') { server.fail = null; return { ok: true } }
    if (path.startsWith('/api/diary/brain')) return { goal: server.goal }
    if (path === '/api/diary/goal') return { ok: true, goal: body.goal }
    if (path === '/api/coach/checkin/start') return server.start
    if (path === '/api/coach/checkin/turn') return server.turn
    if (path === '/api/coach/checkin/apply') return { ok: true, applied: { kind: body.kind, from: 2400, to: 2300 } }
    if (path === '/api/coach/checkin/quick') return { convo: { id: 'q1', status: 'done', turns: [], verdict: { wins: [], changes: ['Keep your calories as they are this week.'], focus: 'Aim for 8500 steps a day.', question: '', move: 0, byCode: true }, applied: [] }, moves: [{ kcal: 0, to: 2400 }], protein: null }
    throw new Error('unexpected ' + path)
  }),
}))
vi.mock('../lib/speech.js', () => ({ speak: vi.fn(), hush: vi.fn(), speechSupported: () => false }))
const mic = vi.hoisted(() => ({ later: false }))
vi.mock('../lib/listen.js', () => ({ listen: vi.fn(), listenSupported: () => false, listenReady: async () => mic.later }))
import CoachCheckin from './CoachCheckin.jsx'

const convo = (extra = {}) => ({ id: 'abc12345xyz', status: 'open', turns: [{ role: 'coach', text: 'Hi Faraaz. How did the last 7 days feel?' }], applied: [], verdict: null, topics: {}, ...extra })
let host, root, toast
beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  calls.length = 0
  Object.assign(server, { goal: 'recomp', fail: null, start: { convo: convo(), moves: [{ kcal: -100, to: 2300 }, { kcal: 0, to: 2400 }], protein: null } })
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host)
  toast = vi.fn(); useUI.setState({ toast })
  useStore.setState({ user: { id: 'u1', name: 'Faraaz' } })
  useStore.setState(st => ({ S: { ...st.S, unit: 'kg', bodyweight: [] } }))
})
afterEach(() => { act(() => root.unmount()); host.remove() })

const mount = async () => { await act(async () => { root.render(<MemoryRouter><CoachCheckin /></MemoryRouter>) }); await act(async () => {}) }
const click = async label => { const b = [...host.querySelectorAll('button')].find(x => x.textContent.includes(label)); if (!b) throw new Error('no button ' + label); await act(async () => { b.click() }); await act(async () => {}) }
const type = async words => {
  const ta = host.querySelector('.composer textarea')
  const set = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set
  await act(async () => { set.call(ta, words); ta.dispatchEvent(new Event('input', { bubbles: true })) })
  await act(async () => { host.querySelector('[aria-label="Send"]').click() }); await act(async () => {})
}

describe('Talk to Coach', () => {
  it('starts only on a tap, then shows the opener', async () => {
    await mount()
    expect(calls.some(c => c[0] === '/api/coach/checkin/start')).toBe(false)
    await click('Start check-in')
    expect(host.textContent).toContain('Hi Faraaz.')
  })

  it('asks for a goal first when none is set', async () => {
    server.goal = null
    await mount()
    expect(host.textContent).not.toContain('Start check-in')
    await click('Recomposition')
    expect(calls.find(c => c[0] === '/api/diary/goal')[1].goal).toBe('recomp')
    expect(host.textContent).toContain('Start check-in')
  })

  it('a number they said is saved only after a tap', async () => {
    await mount(); await click('Start check-in')
    server.turn = { say: 'Noted.', numbers: [{ kind: 'weight', value: 79.6, unit: 'kg' }], convo: convo({ turns: [...convo().turns, { role: 'me', text: 'I was 79.6' }, { role: 'coach', text: 'Noted.' }] }) }
    await type('I was 79.6')
    expect(useStore.getState().S.bodyweight).toHaveLength(0)
    await click("Save Today's weight 79.6 kg")
    expect(useStore.getState().S.bodyweight.at(-1).w).toBe(79.6)
  })

  it('the verdict offers Apply for the allowed move, and Apply goes to the server', async () => {
    await mount(); await click('Start check-in')
    server.turn = { say: 'Here is the plan.', done: true, convo: convo({ status: 'done', verdict: { wins: ['Waist is down.'], changes: [], focus: 'Keep walking.', question: '', move: -100 } }), moves: [{ kcal: -100, to: 2300 }, { kcal: 0, to: 2400 }] }
    await type("that's all")
    expect(host.textContent).toContain('Waist is down.')
    await click('Apply: -100 kcal, to 2300')
    expect(calls.find(c => c[0] === '/api/coach/checkin/apply')[1]).toMatchObject({ id: 'abc12345xyz', kind: 'kcal' })
    expect(host.textContent).toContain('Calories updated')
    expect(host.querySelector('.composer')).toBeNull()
  })

  it('Coach switched off: the quick form instead, with a verdict from code', async () => {
    server.fail = { path: '/api/coach/checkin/start', message: 'Coach is not switched on on this server', code: 'off' }
    await mount(); await click('Start check-in')
    await click('Use the quick check-in')
    await click('7')
    await click('Get my plan')
    expect(calls.find(c => c[0] === '/api/coach/checkin/quick')[1].rating).toBe(7)
    expect(host.textContent).toContain('Worked out from your logs.')
  })

  // Audit 2026-12-23, C1: the helplines are on screen whatever shape the answer has.
  it('a crisis answer shows the helplines and closes the box to type in', async () => {
    await mount(); await click('Start check-in')
    server.turn = { say: 'Please talk to someone now: Samaritans on 116 123.', crisis: true, done: true, convo: convo({ status: 'crisis', turns: [{ role: 'coach', text: 'Please talk to someone now: Samaritans on 116 123.' }] }) }
    await type('a dark message')
    expect(host.textContent).toContain('116 123')
    expect(host.querySelector('.composer')).toBeNull()
  })

  it('an answer without a conversation (an older server) is still shown', async () => {
    await mount(); await click('Start check-in')
    server.turn = { say: 'Samaritans on 116 123.', crisis: true, done: true }
    await type('a dark message')
    expect(host.textContent).toContain('Samaritans on 116 123.')
    expect(host.querySelector('.composer')).toBeNull()
  })

  it('no connection: a message that says they may be in danger still gets the helplines', async () => {
    await mount(); await click('Start check-in')
    server.fail = { path: '/api/coach/checkin/turn', message: 'offline' }
    await type('I don’t want to live anymore')
    expect(host.textContent).toContain('116 123')
    expect(host.textContent).not.toContain('offline')
  })

  it('the quick form shows them too, with or without a connection', async () => {
    const { crisisScreen } = await import('../../../api/crisis-core.js')
    expect(crisisScreen('I want to die')).toBe(true)
    server.fail = { path: '/api/coach/checkin/quick', message: 'offline' }
    await mount(); await click('Quick 60-second check-in')
    const ta = host.querySelector('textarea')
    const set = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set
    await act(async () => { set.call(ta, 'I want to die'); ta.dispatchEvent(new Event('input', { bubbles: true })) })
    await click('Get my plan')
    expect(host.textContent).toContain('116 123')
  })

  it('H7: asks before the first check-in, says what is sent and to whom, and starts on Allow', async () => {
    server.fail = { path: '/api/coach/checkin/start', code: 'consent', message: 'needs your go-ahead', ask: { name: 'OpenRouter', noTraining: true, sends: ['Your weight and waist', 'Food: average calories'] } }
    await mount()
    await click('Start check-in')
    expect(host.textContent).toContain('Talk to OpenRouter?')
    expect(host.textContent).toContain('Food: average calories')
    expect(host.textContent).toContain('not to keep or train on it')
    expect(calls.some(c => c[0].endsWith('/consent'))).toBe(false)
    await click('Allow')
    expect(calls.find(c => c[0].endsWith('/consent'))[1]).toMatchObject({ allow: true, name: 'OpenRouter' })
    expect(host.textContent).toContain('Hi Faraaz.')
  })
  it('H7: not now goes to the quick form, and nothing is allowed', async () => {
    server.fail = { path: '/api/coach/checkin/start', code: 'consent', message: 'x', ask: { name: 'OpenAI', noTraining: false, sends: [] } }
    await mount(); await click('Start check-in')
    expect(host.textContent).toContain('OpenAI handles it under its own privacy terms')
    await click('Not now')
    expect(host.textContent).toContain('How was your week, from 1 to 10?')
    expect(calls.some(c => c[0].endsWith('/consent'))).toBe(false)
  })
  it('H7: a go-ahead asked for in the middle sends the same answer after Allow', async () => {
    await mount(); await click('Start check-in')
    server.fail = { path: '/api/coach/checkin/turn', code: 'consent', message: 'x', ask: { name: 'OpenAI', sends: [] } }
    server.turn = { say: 'Good.', convo: convo({ turns: [{ role: 'me', text: 'fine week' }, { role: 'coach', text: 'Good.' }] }) }
    await type('fine week'); await click('Allow')
    expect(calls.filter(c => c[0].endsWith('/turn')).map(c => c[1].text)).toEqual(['fine week', 'fine week'])
    expect(host.textContent).toContain('Good.')
  })
  it('M6: what they said has its own look, not Coach\'s', async () => {
    await mount(); await click('Start check-in')
    server.turn = { say: 'Good.', convo: convo({ turns: [{ role: 'me', text: 'fine week' }, { role: 'coach', text: 'Good.' }] }) }
    await type('fine week')
    expect(host.querySelector('.msg.user').textContent).toBe('fine week')
  })
  it('M7: the mic is there on the first question once the phone has said it can listen', async () => {
    mic.later = true
    try { await mount(); await click('Start check-in'); expect(host.querySelector('[aria-label="Speak"]')).not.toBeNull() } finally { mic.later = false }
  })
})
