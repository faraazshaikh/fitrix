// @vitest-environment happy-dom
// One Coach: what is said goes to the right part, and nothing changes before a tap.
import React, { act } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { DEF, useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { EXDB } from '../lib/exercises.js'

const calls = vi.hoisted(() => [])
const server = vi.hoisted(() => ({ wants: [], fail: [], status: null, setup: null, diet: null }))
vi.mock('../lib/api.js', async orig => ({ ...(await orig()),
  api: vi.fn(async (path, opts) => {
    const body = opts?.body ? JSON.parse(opts.body) : null
    if (path !== '/api/coach/status') calls.push([path, body])
    const f = server.fail.find(x => x.path === path)
    if (f) { server.fail.splice(server.fail.indexOf(f), 1); throw Object.assign(new Error(f.message || 'no'), { status: f.status, data: { code: f.code, ask: f.ask } }) }
    if (path === '/api/coach/status') return server.status
    if (path === '/api/coach/talk') return { wants: server.wants, say: null }
    if (path === '/api/coach/diet') return server.diet
    if (path === '/api/coach/answer') return { say: 'You have 920 kcal left.', flag: null }
    if (path === '/api/coach/diet/apply') return { ok: true, total: 1872 }
    if (path === '/api/setup') return server.setup
    if (path === '/api/coach/disclosure') return { provider: 'compatible', host: 'openrouter.ai' }
    if (path === '/api/coach/meal') return { items: [], meal: null, day: 'today', say: 'Ate it.' }
    if (/^\/api\/coach\/(plan|review|ask)$/.test(path)) { server.status = { job: { id: 'j1', kind: 'review', state: 'running', startedAt: Date.now() }, pending: null, cap: null, last: null }; return { job: { id: 'j1' } } }
    return { ok: true }
  }),
}))
vi.mock('../lib/listen.js', () => ({ listen: vi.fn(), listenSupported: () => false, listenReady: async () => false }))
import CoachTalk from './CoachTalk.jsx'
import { _resetAiConsent, allowAi } from '../lib/coach-consent.js'

const DIET = { say: 'Here is the change.', at: 'T1', steps: [{ op: 'swap', id: 'a', ref: 'r', qty: 3, unit: 'serving' }], proposed: [{ do: 'swap', id: 'a', food: { name: 'Chapati' } }], before: { kcal: 1870, p: 120 }, after: { kcal: 1872, p: 121 }, target: { kcal: 2100, p: 151 },
  rows: [{ op: 'swap', slot: 'dinner', from: { name: 'Rice, raw', qty: 60, unit: 'g' }, to: { name: 'Chapati/Roti', qty: 3, unit: 'serving', unitName: 'chapati' }, kcal: 2 }] }
const ANSWERS = { goal: 'fat', goals: ['fat', 'strength'], days: 3, minutes: 90, place: 'full', experience: 'returning', injuries: ['shoulder', 'other'], injuryNote: 'secret tendon', health: [], doctorOk: false }
const ex = EXDB.slice(0, 2).map(e => ({ id: e.id, sets: 3, reps: 10 }))
let host, root, was, path
const Where = () => { path = useLocation().pathname; return null }
const mount = async (S = {}) => {
  useStore.setState({ S: { ...JSON.parse(JSON.stringify(DEF)), routines: [{ id: 'r1', name: 'Upper', ex }], coach: { consent: { agreedAt: 'x', version: 2 }, chat: [], log: [], snapshots: [], timings: [], profile: null }, ...S }, user: { id: 'u1' }, ready: true, config: { coach: { enabled: true } }, syncNow: vi.fn(async () => ({})) })
  await act(async () => root.render(<MemoryRouter initialEntries={['/coach']}><Where /><CoachTalk /></MemoryRouter>)); await act(async () => {})
}
const button = w => [...host.querySelectorAll('button')].find(b => b.textContent.trim() === w || b.getAttribute('aria-label') === w)
const tick = async () => { for (let i = 0; i < 4; i++) await act(async () => { await Promise.resolve() }) }
const click = async w => { const b = button(w); if (!b) throw new Error('no button ' + w + ' in ' + host.textContent); await act(async () => b.click()); await tick() }
const type = async words => { const ta = host.querySelector('.composer textarea'); await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(ta, words); ta.dispatchEvent(new Event('input', { bubbles: true })) }); await click('Send') }
const sent = p => calls.filter(c => c[0] === p).map(c => c[1])
beforeEach(async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true; calls.length = 0; was = useStore.getState(); localStorage.clear(); _resetAiConsent()
  Object.assign(server, { wants: [], fail: [], status: { job: null, pending: null, cap: null, last: null }, setup: { state: 'done', answers: ANSWERS }, diet: DIET })
  await allowAi({ key: 'server|compatible|openrouter.ai', via: 'server', provider: 'compatible', host: 'openrouter.ai', name: 'OpenRouter' })
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); useUI.setState({ toast: vi.fn() })
})
afterEach(() => { act(() => root.unmount()); host.remove(); useStore.setState({ S: was.S, user: was.user, ready: was.ready, config: was.config, syncNow: was.syncNow }) })

it('a change to the diet is shown with its numbers, made with a tap, and taken back with Undo', async () => {
  server.wants = [{ kind: 'diet', text: 'swap rice for roti at dinner' }]
  await mount(); await type('swap rice for roti at dinner')
  expect(sent('/api/coach/talk')[0]).toEqual({ text: 'swap rice for roti at dinner', open: null })
  expect(host.textContent).toContain('3 chapatis at dinner, instead of Rice, raw (60 g)'); expect(host.textContent).toContain('1,870 → 1,872 calories a day'); expect(host.textContent).toContain('Your target is 2,100 calories and 151 g protein')
  expect(sent('/api/coach/diet/apply')).toEqual([])
  await type('make it 2'); expect(sent('/api/coach/talk')[1].open).toBe('diet'); expect(sent('/api/coach/diet')[1].proposed).toEqual(DIET.proposed)
  await click('Change my diet'); expect(sent('/api/coach/diet/apply')).toEqual([{ steps: DIET.steps, at: 'T1' }]); expect(host.textContent).toContain('now 1,872 calories a day')
  await click('Undo'); expect(sent('/api/coach/diet/undo')).toHaveLength(1); expect(host.textContent).toContain('back to how it was')
})
it('"can’t do that" leaves a change that is already on the screen', async () => {
  server.wants = [{ kind: 'diet', text: 'x' }]; await mount(); await type('x')
  server.diet = { say: 'That would leave your day under 1,500 calories.', rows: [], steps: [] }; await type('no dinner at all')
  expect(host.textContent).toContain('under 1,500'); expect(button('Change my diet')).toBeTruthy()
})
it('two things in one message go to two places', async () => {
  server.wants = [{ kind: 'diet', text: 'roti for rice' }, { kind: 'workout', text: 'my shoulder hurts' }]
  await mount(); await type('roti for rice, and my shoulder hurts')
  expect(sent('/api/coach/diet')[0].text).toBe('roti for rice'); expect(sent('/api/coach/review')[0].note).toBe('my shoulder hurts'); expect(button('Change my diet')).toBeTruthy()
  // The profile the plan Coach needs comes from the setup, without what was typed about the injury.
  const p = useStore.getState().S.coach.profile
  expect(p).toMatchObject({ goal: 'fatloss', experience: 'returning', daysPerWeek: 3, sessionMin: 90, equipment: [] }); expect(p.limitations).toContain('shoulder'); expect(JSON.stringify(calls) + JSON.stringify(p)).not.toContain('tendon')
})
it('no workout plan yet: shows what it goes by and builds only after a tap', async () => {
  server.wants = [{ kind: 'workout', text: 'more legs' }]
  await mount({ routines: [] }); await type('more legs')
  expect(host.textContent).toContain('no workout plan to change yet'); expect(host.textContent).toContain('3 days a week, 90 minutes'); expect(host.textContent).toContain('tell me here if it matters'); expect(sent('/api/coach/plan')).toEqual([])
  await click('Build my plan'); expect(sent('/api/coach/plan')[0].intake).toMatchObject({ goal: 'fatloss', daysPerWeek: 3 }); expect(sent('/api/coach/plan')[0].intake.notes).toContain('more legs'); expect(host.textContent).toContain('building it now')
})
it('without setup answers it asks for them first', async () => {
  server.setup = { state: 'skipped', answers: null }; server.wants = [{ kind: 'plan', text: 'x' }]
  await mount(); await type('build me a plan'); await click('Answer a few questions'); expect(path).toBe('/coach/intake')
})
it('a new plan waiting: what is said changes that plan; a question goes to a question', async () => {
  server.status = { job: null, pending: { id: 'p1', kind: 'create', iteration: 1, bundle: { name: 'Three days', summary: 's', week: { 1: 'a' }, routines: [{ id: 'a', name: 'Day A', ex }] } }, cap: null, last: null }
  server.wants = [{ kind: 'workout', text: 'not on Friday' }]
  await mount(); expect(host.textContent).toContain('Three days'); await type('not on Friday')
  expect(sent('/api/coach/talk')[0].open).toBe('plan'); expect(sent('/api/coach/plan')[0]).toMatchObject({ refine: 'not on Friday' })
  server.wants = [{ kind: 'question', text: 'how long should I rest?' }]; await type('how long should I rest?'); expect(sent('/api/coach/answer')[0]).toMatchObject({ text: 'how long should I rest?', date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), time: expect.stringMatching(/^\d{2}:\d{2}$/) }); expect(host.textContent).toContain('920 kcal left')
})
it('the calorie target and the check-in go to the check-in', async () => {
  server.wants = [{ kind: 'target', text: 'x', say: 'I change your calories in the weekly check-in.' }]
  await mount(); await type('1200 calories please'); expect(host.textContent).toContain('weekly check-in'); await click('Start the check-in'); expect(path).toBe('/coach/checkin')
})
it('one yes: says what goes out, turns on the workout part too, and then sends the same message', async () => {
  server.wants = [{ kind: 'question', text: 'hi' }]; server.fail = [{ path: '/api/coach/talk', code: 'consent', ask: { name: 'OpenRouter', noTraining: true, sends: ['The foods and amounts in My diet'] } }]
  await mount({ coach: null }); await type('hi'); expect(host.textContent).toContain('Let OpenRouter read what you tell me?'); expect(host.textContent).toContain('The foods and amounts in My diet'); expect(sent('/api/coach/ask')).toEqual([])
  await click('Allow'); expect(sent('/api/coach/talk/consent')).toEqual([{ allow: true, name: 'OpenRouter' }]); expect(useStore.getState().S.coach.consent.version).toBe(2); expect(sent('/api/coach/answer')).toHaveLength(1); expect(host.querySelectorAll('.msg.user')).toHaveLength(1)
})
it('the workout part taken back alone is asked for again, never switched on quietly', async () => {
  server.wants = [{ kind: 'workout', text: 'hi' }]
  await mount({ coach: null }); await type('hi'); expect(host.textContent).toContain('Let the AI see your training?'); expect(useStore.getState().S.coach?.consent).toBeFalsy()
  await click('Not now'); expect(sent('/api/coach/review')).toEqual([])
})
it('a failure half way does only the rest again', async () => {
  server.wants = [{ kind: 'ate', text: 'egg' }, { kind: 'diet', text: 'roti' }]; server.fail = [{ path: '/api/coach/diet', code: 'provider', message: 'Coach took too long. Try again.' }]
  await mount(); await type('egg, and roti for rice'); expect(host.textContent).toContain('took too long'); await click('Try again')
  expect(sent('/api/coach/talk')).toHaveLength(1); expect(sent('/api/coach/meal')).toHaveLength(1); expect(button('Change my diet')).toBeTruthy()
})
it('how a job ended is said here once, and the kept thread is not repeated on opening', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  try {
    server.wants = [{ kind: 'workout', text: 'x' }]
    await mount({ coach: { consent: { agreedAt: 'x', version: 2 }, chat: [{ id: 'old', role: 'coach', kind: 'text', text: 'An old line' }], log: [], snapshots: [], timings: [], profile: { goal: 'muscle' } } })
    expect(host.textContent).not.toContain('An old line'); await type('x')
    server.status = { job: null, pending: null, cap: null, last: { id: 'j1', kind: 'review', outcome: 'nochange', reading: 'All good as it is.' } }
    await act(async () => { await vi.advanceTimersByTimeAsync(3500) }); await tick()
    expect(host.textContent.split('All good as it is.')).toHaveLength(2)
  } finally { vi.useRealTimers() }
})

it('a weight and a waist they say are saved with a tap each, not before', async () => {
  server.wants = [{ kind: 'body', text: 'I was 83.4, waist 34', numbers: [{ kind: 'weight', value: 83.4 }, { kind: 'waist', value: 34 }] }]
  await mount({ bodyweight: [], measurements: [] }); await type('I was 83.4, waist 34'); const S = () => useStore.getState().S
  expect(S().bodyweight).toHaveLength(0); await click('Save Today\'s weight 83.4 kg'); expect(S().bodyweight.at(-1).w).toBe(83.4); expect(host.textContent).toContain('Saved: Today\'s weight 83.4 kg.')
  expect(S().measurements).toHaveLength(0); await click('Save Waist 34 in'); expect(S().measurements.at(-1).waist).toBeCloseTo(86.4, 1); expect(button('Save Waist 34 in')).toBeFalsy()
})
it('How am I doing? is one tap', async () => {
  server.wants = [{ kind: 'question', text: 'How am I doing?' }]; await mount(); await click('How am I doing?'); expect(sent('/api/coach/talk')).toHaveLength(0); expect(sent('/api/coach/answer')[0].text).toBe('How am I doing?')
})
