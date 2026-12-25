// The setup's words and small rules, and that its lists are the server's own (api/setup.js).
import { describe, expect, it } from 'vitest'
import * as app from './setup.js'
import * as server from '../../../api/setup.js'

const NOW = new Date(2026, 11, 25)
const FULL = { ...app.EMPTY, goal: 'lose', sex: 'male', dob: '1994-03-12', heightCm: 172, weightKg: 78, place: 'full', experience: 'regular', job: 'desk', diet: 'halal' }
const words = x => [x.why, x.doctor, x.tune].join(' ')
const says = over => { const a = server.cleanSetup({ ...FULL, ...over }, NOW).answers; return app.explain(a, server.workOut(a, { now: NOW })) }

describe('the setup', () => {
  it.each(['GOALS', 'PLACES', 'EXPERIENCE', 'JOBS', 'MINUTES', 'INJURIES', 'ALLERGIES', 'DIETS', 'HEALTH'])('%s: the same answers on the phone and the server', k => expect(app[k].map(x => x[0])).toEqual(server[k]))
  it('answers the screens let through are answers the server takes', () => {
    expect(app.STEPS.map(s => app.problem(s, FULL, NOW))).toEqual(app.STEPS.map(() => null)); expect(server.cleanSetup(FULL, NOW).error).toBeUndefined()
    expect(app.reach(FULL, NOW)).toBe(8); expect(app.reach(app.EMPTY, NOW)).toBe(0); expect(app.reach({ ...app.EMPTY, goal: 'gain' }, NOW)).toBe(2); expect(app.reach({ ...FULL, diet: '' }, NOW)).toBe(6)
  })
  it('under 18 is told why; the birthday itself counts', () => {
    expect(app.problem('about', { ...FULL, dob: '2008-12-26' }, NOW)).toMatch(/18 or over/); expect(app.problem('about', { ...FULL, dob: '2008-12-25' }, NOW)).toBeNull()
    expect(app.problem('about', { ...FULL, dob: '2027-01-01' }, NOW)).toMatch(/date of birth/)
  })
  it('a height or weight half typed is not scolded, a wrong one is', () => {
    expect(app.problem('about', { ...FULL, heightCm: 17 }, NOW)).toBe(''); expect(app.problem('about', { ...FULL, heightCm: 300 }, NOW)).toMatch(/120 to 230/)
    expect(app.problem('about', { ...FULL, weightKg: 7 }, NOW)).toBe(''); expect(app.problem('about', { ...FULL, weightKg: 780 }, NOW)).toMatch(/35 to 250/); expect(app.problem('about', { ...FULL, weightKg: null }, NOW)).toBe('')
  })
  it('explains the number it shows', () => {
    expect(says({})).toEqual({ why: 'You burn about 2,340. About 400 less a day loses fat at a safe pace.', doctor: '', tune: 'Coach fine-tunes it from your real weight and food.' })
    const h = says({ health: ['heart'] }); expect(words(h)).toMatch(/won't cut your calories because of your health answers/); expect(h.doctor).toMatch(/see a doctor/); expect(h.tune).toBe('')
    const thin = says({ heightCm: 185, weightKg: 58 }); expect(words(thin)).toMatch(/at your weight/)
    const small = says({ sex: 'female', dob: '1960-01-01', heightCm: 150, weightKg: 50, days: 1 }); expect(words(small)).toMatch(/as far as is safe for you|would not be safe/)
    const p = says({ sex: 'female', health: ['pregnant'] }); expect(words(p)).not.toMatch(/\d/); expect(p.doctor).toMatch(/doctor or midwife/)
    expect(app.explain({ ...FULL, health: [] }, { targets: { kcal: 2000 }, held: null, fromPlan: true }).why).toMatch(/trainer/)
  })
})
