import { describe, expect, it } from 'vitest'
import { saveChip, chipLabel, chipUnit } from './checkin-chips.js'

describe('saving a number said in a check-in', () => {
  it('a weight goes in as a weigh-in, in the profile unit', () => {
    const s = { unit: 'kg', bodyweight: [] }
    expect(saveChip(s, { kind: 'weight', value: 79.6 }, '2026-12-20')).toBe(true)
    expect(s.bodyweight.at(-1).d).toBe('2026-12-20')
    expect(s.bodyweight.at(-1).w).toBe(79.6)
  })
  it('a waist in inches is stored in cm, on today\'s entry, keeping the rest of it', () => {
    const s = { measurements: [{ d: '2026-12-20', t: 1, chest: 100 }] }
    expect(saveChip(s, { kind: 'waist', value: 34, unit: 'cm' }, '2026-12-20')).toBe(true)
    const e = s.measurements.find(x => x.d === '2026-12-20')
    expect(e.waist).toBeCloseTo(86.36, 1)
    expect(e.chest).toBe(100)
    expect(s.measurements.filter(x => x.d === '2026-12-20')).toHaveLength(1)
  })
  it('a cm profile keeps cm', () => {
    const s = { lengthUnit: 'cm', measurements: [] }
    saveChip(s, { kind: 'waist', value: 88 }, '2026-12-20')
    expect(s.measurements[0].waist).toBe(88)
    expect(chipUnit(s, 'waist')).toBe('cm')
  })
  it('refuses junk: an unknown kind, zero, or a bad day', () => {
    const s = { bodyweight: [], measurements: [] }
    expect(saveChip(s, { kind: 'arms', value: 14 }, '2026-12-20')).toBe(false)
    expect(saveChip(s, { kind: 'weight', value: 0 }, '2026-12-20')).toBe(false)
    expect(saveChip(s, { kind: 'weight', value: 80 }, 'today')).toBe(false)
    expect(s.bodyweight).toHaveLength(0)
  })
  it('the label shows the unit that will be saved', () => {
    expect(chipLabel({ unit: 'lb' }, { kind: 'weight', value: 176 })).toBe("Today's weight 176 lb")
    expect(chipLabel({}, { kind: 'waist', value: 34 })).toBe('Waist 34 in')
  })
})
