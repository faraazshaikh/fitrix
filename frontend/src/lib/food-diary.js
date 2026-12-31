// The Food screen's pure helpers (views/Food.jsx). The portion maths is the server's own
// (api/food-core.js), so the calories shown before saving are the calories saved.
import { UNITS, UNIT_LABEL, gramsFor, macrosFor } from '../../../api/food-core.js'

export { gramsFor, macrosFor }

export const SLOTS = [
  { id: 'breakfast', label: 'Breakfast' },
  { id: 'lunch', label: 'Lunch' },
  { id: 'snacks', label: 'Snacks' },
  { id: 'dinner', label: 'Dinner' },
]

/** The meal a log most likely belongs to at this hour. */
export function slotFor(hour) {
  if (hour < 11) return 'breakfast'
  if (hour < 15) return 'lunch'
  if (hour < 18) return 'snacks'
  return 'dinner'
}

/**
 * The portions offered for a food, its own serving first ("chapati (36 g)"), then the household
 * measures. Each is { unit, label, step, start }: grams start at 100 and move by 10, the rest by a half.
 */
export function portionOptions(food) {
  const out = []
  if (food?.serving?.g) out.push({ unit: 'serving', label: food.serving.unit + ' (' + Math.round(food.serving.g) + ' g)', step: 0.5, start: 1 })
  for (const u of Object.keys(UNITS)) {
    if (u === 'ml') continue
    out.push({ unit: u, label: UNIT_LABEL[u], step: u === 'g' ? 10 : 0.5, start: u === 'g' ? 100 : 1 })
  }
  return out
}

// "4 eggs", "2 chapatis", "3 tall glasses", "2 cherries": the food list names one of them.
function many(one, q) {
  if (!(q > 1) || /(^|\s)(small|fish)$|[^s]s$/i.test(one)) return one
  return one.replace(/([^aeiou])y$/i, '$1ie').replace(/(half)$/i, m => m.slice(0, -1) + 've').replace(/(ss|x|ch|sh)$/i, '$1e') + 's'
}

/** "2 chapatis", "150 g", "1.5 katori": how an entry's amount reads. */
export function amountText(e) {
  if (!e || e.qty == null) return ''
  const q = Number(e.qty)
  const n = Number.isInteger(q) ? String(q) : String(Math.round(q * 10) / 10)
  if (e.unit === 'g' || e.unit === 'ml') return n + ' ' + e.unit
  if (e.unit === 'serving') return n + ' ' + many(e.unitName || 'serving', q)
  return n + ' ' + (e.unit === 'cup' ? many('cup', q) : e.unit)
}

/**
 * How far along a target a number is, for a bar: 0 to 100, plus whether it went past. The screen
 * shows "over" in the same colour as "under": a target is a guide, not a test.
 */
export function progress(value, target) {
  const v = Number(value) || 0, t = Number(target)
  if (!(t > 0)) return { pct: 0, over: false, left: null }
  return { pct: Math.min(100, Math.round((v / t) * 100)), over: v > t, left: Math.round(t - v) }
}

/** "1,240" for 1240. */
export const kcalText = n => (n == null ? '–' : Math.round(Number(n)).toLocaleString('en-GB'))

/** One decimal at most, no trailing zero. */
export const gText = n => (n == null ? '–' : String(Math.round(Number(n) * 10) / 10))

/** Entries of one meal of the day, and their calories. */
export function slotTotals(food, slot) {
  const list = (Array.isArray(food) ? food : []).filter(e => e.slot === slot)
  return { list, kcal: list.reduce((t, e) => t + (Number(e.kcal) || 0), 0) }
}

/** Water as "1.25 l" (or "750 ml" under a litre). */
export const waterText = ml => (ml >= 1000 ? (Math.round(ml / 10) / 100) + ' l' : Math.round(ml) + ' ml')

/** A date moved by n days, 'YYYY-MM-DD' in, 'YYYY-MM-DD' out (no time zones involved). */
export function shiftDay(date, n) {
  const d = new Date(date + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
