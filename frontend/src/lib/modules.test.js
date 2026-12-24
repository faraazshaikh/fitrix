import { describe, expect, it } from 'vitest'
import { CUT, isOn } from './modules.js'

const KEPT = ['effort', 'plates', 'body', 'health', 'coach']
describe('modules', () => {
  it('a profile that had everything on opens with only what was kept', () => {
    const S = { modules: Object.fromEntries([...CUT, ...KEPT].map(id => [id, true])), checkIn: true }
    expect([...CUT, ...KEPT].filter(id => isOn(S, id))).toEqual(KEPT)
  })
  it('a profile that had switched a kept part off gets it back, as there is no switch any more', () => {
    for (const id of KEPT) expect(isOn({ modules: { [id]: false } }, id)).toBe(true)
  })
  it('reads the same with no profile at all', () => {
    expect(isOn(null, 'body')).toBe(true); expect(isOn(undefined, 'seasonal')).toBe(false)
  })
})
