import { describe, expect, it } from 'vitest'
import { slotFor, portionOptions, amountText, progress, kcalText, gText, slotTotals, waterText, shiftDay, gramsFor, macrosFor } from './food-diary.js'

describe('food diary helpers', () => {
  it('guesses the meal from the hour', () => {
    expect([7, 12, 16, 21].map(slotFor)).toEqual(['breakfast', 'lunch', 'snacks', 'dinner'])
  })
  it('offers the food\'s own serving first, then household measures', () => {
    const opts = portionOptions({ serving: { unit: 'chapati', g: 36 } })
    expect(opts[0]).toEqual({ unit: 'serving', label: 'chapati (36 g)', step: 0.5, start: 1 })
    expect(opts.map(o => o.unit)).toEqual(['serving', 'g', 'katori', 'tsp', 'tbsp', 'cup'])
    expect(portionOptions({}).map(o => o.unit)[0]).toBe('g')
  })
  it('the phone and the server agree on the numbers', () => {
    const food = { per100: { kcal: 200, p: 6, c: 36, f: 3.5 }, serving: { g: 36 } }
    expect(macrosFor(food, gramsFor(food, 2, 'serving'))).toEqual({ kcal: 144, p: 4.3, c: 25.9, f: 2.5 })
  })
  it('reads amounts, totals and water the plain way', () => {
    const n = (qty, unitName) => amountText({ qty, unit: 'serving', unitName })
    expect([n(2, 'chapati'), n(4, 'egg'), n(1, 'egg'), n(0.5, 'bowl'), n(1.5, 'bowl'), n(2, 'tall glass'), n(2, 'cherry'), n(3, 'sandwich'), n(2, 'cookies'), n(2, 'fish'), n(2, 'half')])
      .toEqual(['2 chapatis', '4 eggs', '1 egg', '0.5 bowl', '1.5 bowls', '2 tall glasses', '2 cherries', '3 sandwiches', '2 cookies', '2 fish', '2 halves'])
    expect(amountText({ qty: 2, unit: 'cup' })).toBe('2 cups'); expect(amountText({ qty: 2, unit: 'katori' })).toBe('2 katori')
    expect(amountText({ qty: 150, unit: 'g' })).toBe('150 g')
    expect(amountText({ qty: 1.5, unit: 'katori' })).toBe('1.5 katori')
    expect(amountText({ src: 'quick' })).toBe('')
    expect(kcalText(1240)).toBe('1,240')
    expect(gText(4.25)).toBe('4.3')
    expect(slotTotals([{ slot: 'lunch', kcal: 300 }, { slot: 'lunch', kcal: 144 }, { slot: 'dinner', kcal: 1 }], 'lunch').kcal).toBe(444)
    expect(waterText(750)).toBe('750 ml')
    expect(waterText(1250)).toBe('1.25 l')
  })
  it('a target bar stops at full and says when it went past', () => {
    expect(progress(500, 2000)).toEqual({ pct: 25, over: false, left: 1500 })
    expect(progress(2500, 2000)).toEqual({ pct: 100, over: true, left: -500 })
    expect(progress(100, null)).toEqual({ pct: 0, over: false, left: null })
  })
  it('moves dates across months and years', () => {
    expect(shiftDay('2026-12-31', 1)).toBe('2027-01-01')
    expect(shiftDay('2026-03-01', -1)).toBe('2026-02-28')
  })
})
