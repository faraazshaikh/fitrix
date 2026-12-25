// What was logged on the Food screen, on its way to the server. Every log goes through a short list
// on this phone first: with no connection it waits there and is sent later, so a meal logged in a
// basement gym is not lost. Each carries an id of its own (`cid`), which the server remembers, so one
// that arrived but whose answer did not is never counted twice (api/diary.js once).
// The last day, the recent foods and the foods picked before are kept too, for the screen to open on.
import { api } from './api.js'
import { gramsFor, macrosFor } from '../../../api/food-core.js'

const memory = new Map()   // where localStorage is refused
const read = (k, empty) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? empty } catch { return memory.has(k) ? memory.get(k) : empty } }
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); memory.delete(k) } catch { memory.set(k, v) } }
const K = (what, uid) => 'fitrix_food_' + what + ':' + uid
const TIMEOUT_MS = 15000

export const waiting = uid => { const l = uid ? read(K('waiting', uid), []) : []; return Array.isArray(l) ? l : [] }
const drop = (uid, cid) => write(K('waiting', uid), waiting(uid).filter(x => x.cid !== cid))
export const dropWaiting = (uid, id) => drop(uid, String(id).replace(/^w:/, ''))

export const newCid = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join('')
/** No answer from Fitrix itself: no connection, a time-out, or a proxy saying the server is away. */
export const noAnswer = e => !!e && e.code !== 'not-paired' && (e.status == null || e.status >= 500 || e.status === 429 || e.code === 'bad-response' || !!e.foreign)

const takers = new Set(), results = new Map()
let last = Promise.resolve()

/** Sends what waits, oldest first. Resolves with the ones the server refused, which are let go. */
export function flush(uid) {
  const job = last.then(async () => {
    const refused = []
    for (let it; (it = waiting(uid)[0]);) {
      try {
        const r = await api(it.path, { method: 'POST', body: JSON.stringify({ ...it.body, cid: it.cid }), timeout: TIMEOUT_MS })
        drop(uid, it.cid); results.set(it.cid, { ok: r })
      } catch (e) {
        if (noAnswer(e) || e.status === 401 || e.code === 'not-paired') break
        drop(uid, it.cid)
        if (takers.has(it.cid)) results.set(it.cid, { error: e }); else refused.push({ ...it, message: e.message })
      }
      if (!takers.has(it.cid)) results.delete(it.cid)
    }
    return refused
  })
  last = job.catch(() => {})
  return job
}

/** Logs one thing. Resolves with the server's answer, or { waiting: true } when it is kept for later. */
export async function log(uid, path, body, show = null) {
  const cid = newCid()
  takers.add(cid)
  write(K('waiting', uid), [...waiting(uid), { cid, path, body, ...(show ? { show } : {}) }])
  try {
    await flush(uid)
    const r = results.get(cid)
    if (r?.error) throw r.error
    return r ? r.ok : { waiting: true }
  } finally { takers.delete(cid); results.delete(cid) }
}

/** How a food will read in the list until the server has it. */
export function showFood(food, qty, unit) {
  const g = gramsFor(food, qty, unit)
  return { name: food.name, qty, unit, ...(unit === 'serving' && food.serving ? { unitName: food.serving.unit } : {}), g, ...macrosFor(food, g) }
}

const n = v => Number(v) || 0
/** A day with what still waits for the server added in. */
export function withWaiting(d, items, date) {
  if (!d) return d
  const mine = items.filter(x => x.body?.date === date)
  if (!mine.length) return d
  const food = mine.filter(x => x.path === '/api/diary/food').map(x => ({ ...x.show, id: 'w:' + x.cid, slot: x.body.slot, waiting: true }))
  const totals = { ...(d.totals || {}) }
  for (const k of ['kcal', 'p', 'c', 'f']) totals[k] = Math.round((n(totals[k]) + food.reduce((s, e) => s + n(e[k]), 0)) * 10) / 10
  let water = n(d.water)
  const habits = { ...(d.habits || {}) }
  for (const x of mine) {
    if (x.path === '/api/diary/water') water = Math.max(0, water + n(x.body.ml))
    if (x.path === '/api/diary/habit') habits[x.body.id] = x.body.done
  }
  return { ...d, food: [...(d.food || []), ...food], totals, water, habits }
}

export const keepDay = (uid, date, d) => write(K('day', uid), { date, d })
/** The day to open on with no connection: the kept one, or an empty one with the same targets and habits. */
export function keptDay(uid, date) {
  const k = read(K('day', uid), null)
  if (k?.date === date && k.d) return k.d
  return { food: [], totals: { kcal: 0, p: 0, c: 0, f: 0 }, water: 0, habits: {}, habitList: k?.d?.habitList || [], targets: k?.d?.targets || {}, targetsFrom: k?.d?.targetsFrom || null, planBy: k?.d?.planBy, partial: true }
}
export const keepRecent = (uid, r) => write(K('recent', uid), r)
export const keptRecent = uid => read(K('recent', uid), null)
export function keepFood(uid, f) { if (f?.id && f.per100) write(K('foods', uid), [f, ...read(K('foods', uid), []).filter(x => x.id !== f.id)].slice(0, 40)) }
export const keptFood = (uid, id) => read(K('foods', uid), []).find(f => f.id === id) || null

/** "Reset everything": nothing of the food diary stays on the phone, waiting or not. */
export function clearFood(uid) { for (const w of ['waiting', 'day', 'recent', 'foods']) { try { localStorage.removeItem(K(w, uid)) } catch { /* nothing kept */ } memory.delete(K(w, uid)) } }
