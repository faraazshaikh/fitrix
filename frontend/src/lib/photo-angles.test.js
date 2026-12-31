import { describe, expect, it } from 'vitest'
import { angleOf, anglesByTime, setAngle } from './photo-angles.js'
import { inRange, nearest, photosOf, weightNear, weightPath, at } from './photo-timeline.js'
import { mergeStates } from './sync-merge.js'

const P = (hash, d) => ({ key: hash, d, m: { hash } })
describe('photo angles', () => {
  it('are set, changed and cleared, and junk reads as none', () => {
    const S = {}
    expect(setAngle(S, 'h1', 'front', 5)).toBe(true); expect(S.photoAngles).toEqual({ h1: { a: 'front', _ts: 5 } })
    expect(setAngle(S, 'h1', 'front', 6)).toBe(false); expect(setAngle(S, 'h1', 'sideways', 6)).toBe(false)
    expect(setAngle(S, 'h1', null, 7)).toBe(true); expect(S.photoAngles.h1).toEqual({ _ts: 7 }); expect(angleOf(S, 'h1')).toBeNull()
    expect(angleOf({ photoAngles: [1] }, 0)).toBeNull(); expect(angleOf({ photoAngles: { h: 'front' } }, 'h')).toBeNull(); expect(angleOf(null, 'h')).toBeNull()
  })
  it('two devices that each sorted a photo keep both, the later one of the same photo', () => {
    const base = { workouts: [], routines: [], bodyweight: [] }
    const a = { ...base, _ts: 10, photoAngles: { h1: { a: 'front', _ts: 9 }, h2: { a: 'back', _ts: 3 } } }
    const b = { ...base, _ts: 20, photoAngles: { h1: { a: 'side', _ts: 4 }, h3: { a: 'side2', _ts: 5 } } }
    const out = mergeStates(a, b).photoAngles
    expect([out.h1.a, out.h2.a, out.h3.a]).toEqual(['front', 'back', 'side2'])
  })
  it('by time: only a day with exactly four that all know when', () => {
    const it4 = [3, 1, 4, 2].map(n => ({ d: '2026-09-12', taken: '2026-09-12 08:00:0' + n, n }))
    const m = anglesByTime([...it4, { d: '2026-09-13', taken: '2026-09-13 08:00:00' }])
    expect([...m].map(([i, a]) => i.n + a).sort()).toEqual(['1front', '2side', '3back', '4side2'])
    expect(anglesByTime(it4.map(i => ({ ...i, taken: i.n === 2 ? null : i.taken }))).size).toBe(0)
    expect(anglesByTime(it4.map(i => ({ ...i, taken: '2026-09-12 08:00:00' }))).size).toBe(0)
    expect(anglesByTime([...it4, { d: '2026-09-12', taken: '2026-09-12 09:00:00' }]).size).toBe(0)
  })
})
describe('the timeline sums', () => {
  const S = { photoAngles: { a: { a: 'front' }, b: { a: 'side' }, c: { a: 'front' } } }
  const photos = [P('c', '2026-09-12'), P('x', '2026-09-12'), P('b', '2023-11-16'), P('a', '2023-11-16')]
  it('one photo a day, oldest first, of one angle', () => {
    expect(photosOf(S, photos, 'front').map(p => p.key)).toEqual(['a', 'c'])
    expect(photosOf(S, photos, null).map(p => p.key)).toEqual(['b', 'c'])
  })
  it('a range counts back from the newest photo, and nearest is by day', () => {
    const l = ['2023-11-16', '2026-01-01', '2026-09-12'].map(d => P(d, d))
    expect(inRange(l, 366).map(p => p.d)).toEqual(['2026-01-01', '2026-09-12']); expect(inRange(l, 0)).toHaveLength(3); expect(inRange([], 366)).toEqual([])
    expect(nearest(l, at('2026-02-01'))).toBe(1)
  })
  it('the weight around a day: a week at most, never a guess', () => {
    const bw = [{ d: '2026-09-01', w: 82 }, { d: '2026-09-10', w: 81.4 }, { d: '2026-09-10', w: 81 }, { d: '2026-09-11', w: 0 }]
    expect(weightNear(bw, '2026-09-12')).toEqual({ d: '2026-09-10', w: 81 }); expect(weightNear(bw, '2026-10-01')).toBeNull(); expect(weightNear(undefined, '2026-10-01')).toBeNull()
  })
  it('the line stays in its box and the dot on the line', () => {
    const l = weightPath([{ d: '2026-01-01', w: 80 }, { d: '2026-01-11', w: 90 }, { d: '2025-01-01', w: 10 }], '2026-01-01', '2026-01-21', 100, 50, 5)
    expect(l.path).toBe('M5.0 45.0 L50.0 5.0'); expect(l.yAt('2026-01-06')).toBe(25); expect(l.yAt('2026-01-20')).toBe(5)
    expect(weightPath([{ d: '2026-01-01', w: 80 }], '2026-01-01', '2026-01-21', 100, 50, 5)).toBeNull()
  })
})
