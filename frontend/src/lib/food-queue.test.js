// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'

const net = vi.hoisted(() => ({ calls: [], answer: null }))
vi.mock('./api.js', () => ({ api: vi.fn(async (path, opts) => { const body = JSON.parse(opts.body); net.calls.push([path, body]); return net.answer(path, body) }) }))
import { clearFood, dropWaiting, flush, keepDay, keepFood, keptDay, keptFood, log, noAnswer, showFood, waiting, withWaiting } from './food-queue.js'

const offline = () => { throw new TypeError('Failed to fetch') }
const status = (n, code) => () => { throw Object.assign(new Error('no ' + n), { status: n, data: { code } }) }
beforeEach(() => { localStorage.clear(); net.calls.length = 0; net.answer = () => ({ ok: true, water: 250 }) })

describe('food logged with or without a connection', () => {
  it('sends straight away and keeps nothing when the server answers', async () => {
    expect(await log('u1', '/api/diary/water', { date: '2026-12-24', ml: 250 })).toEqual({ ok: true, water: 250 })
    expect(waiting('u1')).toEqual([])
    expect(net.calls[0][1].cid).toMatch(/^[0-9a-f]{24}$/)
  })
  it('keeps it when nothing answers, and sends it later under the same id, in order', async () => {
    net.answer = offline
    expect(await log('u1', '/api/diary/habit', { date: '2026-12-24', id: 'h', done: true })).toEqual({ waiting: true })
    expect(await log('u1', '/api/diary/habit', { date: '2026-12-24', id: 'h', done: false })).toEqual({ waiting: true })
    const first = net.calls[0][1].cid
    net.calls.length = 0; net.answer = () => ({ ok: true })
    expect(await flush('u1')).toEqual([])
    expect(net.calls.map(c => c[1].done)).toEqual([true, false])
    expect(net.calls[0][1].cid).toBe(first)
    expect(waiting('u1')).toEqual([])
  })
  it('tells whoever logged it when the server says no, and never sends it again', async () => {
    net.answer = status(400)
    await expect(log('u1', '/api/diary/food', { date: '2026-12-24' })).rejects.toThrow('no 400')
    expect(waiting('u1')).toEqual([])
  })
  it('hands back what was refused later, and goes on with the rest', async () => {
    net.answer = offline
    await log('u1', '/api/diary/food', { date: '2026-12-24', ref: 'gone' }, { name: 'Dal' })
    await log('u1', '/api/diary/water', { date: '2026-12-24', ml: 250 })
    net.answer = p => { if (p.endsWith('food')) status(404, 'ref')(); return { ok: true } }
    expect((await flush('u1')).map(x => x.show.name)).toEqual(['Dal'])
    expect(waiting('u1')).toEqual([])
  })
  it('two at once both arrive, each with its own answer', async () => {
    net.answer = (p, b) => ({ ok: true, water: b.ml })
    const [a, b] = await Promise.all([log('u1', '/api/diary/water', { ml: 100 }), log('u1', '/api/diary/water', { ml: 200 })])
    expect([a.water, b.water]).toEqual([100, 200])
  })
  it('one person never sends or sees what another logged on the same phone', async () => {
    net.answer = offline
    await log('u1', '/api/diary/water', { ml: 100 })
    expect(waiting('u2')).toEqual([])
    net.calls.length = 0
    await flush('u2')
    expect(net.calls).toEqual([])
  })
  it('signed out, a busy server or a damaged diary: it waits; a wrong entry does not', () => {
    for (const s of [500, 502, 503, 504, 429]) expect(noAnswer({ status: s })).toBe(true)
    for (const s of [400, 401, 404]) expect(noAnswer({ status: s })).toBe(false)
  })
  // While the server updates itself, the proxy in front answers with a 404 page of its own.
  it('a page from the proxy in front is no refusal: nothing logged is thrown away', async () => {
    net.answer = () => { throw Object.assign(new Error('HTTP 404'), { status: 404, data: {}, foreign: true }) }
    expect(await log('u1', '/api/diary/food', { date: '2026-12-24' }, { name: 'Dal' })).toEqual({ waiting: true })
    expect(await flush('u1')).toEqual([])
    expect(waiting('u1').map(x => x.show.name)).toEqual(['Dal'])
  })
  it('shows what waits in the day: food, totals, water and ticks', () => {
    const food = { id: 'x', name: 'Dal', per100: { kcal: 120, p: 6, c: 15, f: 4 }, serving: { unit: 'bowl', g: 250 } }
    const d = { food: [{ id: 'e1', slot: 'lunch', kcal: 100 }], totals: { kcal: 100, p: 5, c: 0, f: 0 }, water: 250, habits: { a: true } }
    const items = [
      { cid: 'c1', path: '/api/diary/food', body: { date: 'D', slot: 'dinner' }, show: showFood(food, 1, 'serving') },
      { cid: 'c2', path: '/api/diary/water', body: { date: 'D', ml: 500 } },
      { cid: 'c3', path: '/api/diary/habit', body: { date: 'D', id: 'a', done: false } },
      { cid: 'c4', path: '/api/diary/water', body: { date: 'other', ml: 500 } },
    ]
    const v = withWaiting(d, items, 'D')
    expect(v.food[1]).toMatchObject({ id: 'w:c1', slot: 'dinner', name: 'Dal', kcal: 300, waiting: true, unitName: 'bowl' })
    expect(v.totals).toMatchObject({ kcal: 400, p: 20 })
    expect(v.water).toBe(750)
    expect(v.habits).toEqual({ a: false })
    expect(d.food).toHaveLength(1)
  })
  it('opens on the kept day, or on an empty one with the same targets and habits', async () => {
    keepDay('u1', '2026-12-24', { food: [{ id: 'e' }], targets: { kcal: 1800 }, habitList: [{ id: 'h' }] })
    expect(keptDay('u1', '2026-12-24').food).toHaveLength(1)
    expect(keptDay('u1', '2026-12-25')).toMatchObject({ food: [], targets: { kcal: 1800 }, habitList: [{ id: 'h' }], partial: true })
    keepFood('u1', { id: 'dal', name: 'Dal', per100: {} })
    expect(keptFood('u1', 'dal').name).toBe('Dal')
    net.answer = offline
    await log('u1', '/api/diary/water', { ml: 1 })
    dropWaiting('u1', 'w:' + waiting('u1')[0].cid)
    expect(waiting('u1')).toEqual([])
    clearFood('u1')
    expect(Object.keys(localStorage).length).toBe(0)
  })
})
