// The setup's words and small rules, and that its lists are the server's own (api/setup.js).
import { describe, expect, it } from 'vitest'
import * as app from './setup.js'
import * as server from '../../../api/setup.js'

const NOW = new Date(2026, 11, 25)
const FULL = { ...app.EMPTY, goal: 'lose', sex: 'male', dob: '1994-03-12', heightCm: 172, weightKg: 78, place: 'full', experience: 'regular', job: 'desk', diet: 'halal', old: 'no', none: { injuries: true, allergies: true, health: true } }
const words = x => [x.why, x.doctor, x.tune].join(' ')
const says = over => { const a = server.cleanSetup({ ...FULL, ...over }, NOW).answers; return app.explain(a, server.workOut(a, { now: NOW })) }

describe('the setup', () => {
  it.each(['GOALS', 'PLACES', 'EXPERIENCE', 'JOBS', 'MINUTES', 'INJURIES', 'ALLERGIES', 'DIETS', 'HEALTH'])('%s: the same answers on the phone and the server', k => expect(app[k].map(x => x[0])).toEqual(server[k]))
  it('answers the screens let through are answers the server takes', () => {
    const steps = app.stepsFor(FULL); expect(steps.map(s => app.problem(s, FULL, NOW))).toEqual(steps.map(() => null)); expect(server.cleanSetup(FULL, NOW).error).toBeUndefined()
    expect(app.reach(FULL, NOW)).toBe(8); expect(app.reach(app.EMPTY, NOW)).toBe(0); expect(app.reach({ ...app.EMPTY, goal: 'gain' }, NOW)).toBe(1); expect(app.reach({ ...app.EMPTY, goal: 'gain', old: 'no' }, NOW)).toBe(2); expect(app.reach({ ...FULL, diet: '' }, NOW)).toBe(6)
  })
  it('under 18 is told why; the birthday itself counts', () => {
    expect(app.problem('about', { ...FULL, dob: '2008-12-26' }, NOW)).toMatch(/18 or over/); expect(app.problem('about', { ...FULL, dob: '2008-12-25' }, NOW)).toBeNull()
    expect(app.problem('about', { ...FULL, dob: '2027-01-01' }, NOW)).toMatch(/date of birth/)
  })
  it('a height or weight half typed is not scolded, a wrong one is', () => {
    expect(app.problem('about', { ...FULL, heightCm: 17 }, NOW)).toBe(''); expect(app.problem('about', { ...FULL, heightCm: 300 }, NOW)).toMatch(/120 to 230/)
    expect(app.problem('about', { ...FULL, weightKg: 7 }, NOW)).toBe(''); expect(app.problem('about', { ...FULL, weightKg: 780 }, NOW)).toMatch(/35 to 250/); expect(app.problem('about', { ...FULL, weightKg: null }, NOW)).toBe('')
  })
  it('every list needs an answer: something, or None. "Something else" needs its words', () => {
    for (const k of ['injuries', 'allergies', 'health']) { expect(app.problem(k, { ...FULL, none: {} }, NOW), k).toBe(''); expect(app.problem(k, FULL, NOW), k).toBeNull() }
    expect(app.problem('allergies', { ...FULL, allergies: ['other'] }, NOW)).toBe(''); expect(app.problem('allergies', { ...FULL, allergies: ['other'], allergyNote: 'kiwi' }, NOW)).toBeNull()
    expect(app.problem('food', { ...FULL, diet: 'other' }, NOW)).toBe(''); expect(app.problem('food', { ...FULL, diet: 'other', dietNote: 'no beef' }, NOW)).toBeNull(); expect(app.problem('old', { ...FULL, old: '' }, NOW)).toBe('')
  })
  it('several goals: every mix comes out the same as on the server, and the words fit', () => {
    const ids = app.GOALS.map(g => g[0]); expect(ids).toEqual(server.GOALS)
    for (let n = 1; n < 128; n++) {
      const goals = ids.filter((_, i) => n >> i & 1), a = { ...FULL, goals, goal: app.mainGoal(goals), fat: { now: 25, goal: 18 } }
      expect([goals, app.paceOf(goals), app.mainGoal(goals)]).toEqual([goals, server.paceOf(goals), server.mainGoal(goals)])
      const c = server.cleanSetup(a, NOW); expect(c.answers.goals).toEqual(goals)
      const r = server.workOut(c.answers, { now: NOW }), e = app.explain(a, r); expect(app.goalNote(goals)).toBeTruthy(); expect(app.targetTitle(a) + e.why + e.way + app.goalNote(goals)).not.toMatch(/undefined|null/)
      expect(r.targets.kcal).toBe({ lose: 1940, recomp: 2220, gain: 2640 }[app.paceOf(goals)] || 2340)
      let b = app.EMPTY; for (const g of [...goals].reverse()) b = { ...b, ...app.pickGoal(b, g) }
      expect(b.goals).toEqual(goals); for (const g of goals) b = { ...b, ...app.pickGoal(b, g) }; expect([b.goals, b.goal]).toEqual([[], ''])
    }
  })
  it('a body fat with muscle: slower, and it says so', () => {
    const r = says({ goals: ['fat', 'gain'], goal: 'fat', fat: { now: 25, goal: 18 } }); expect(r.way).toMatch(/or a little more with new muscle.*Without the muscle goal it goes faster/)
    expect(app.targetTitle({ goals: ['fat', 'gain'], goal: 'fat', fat: { goal: 18 } })).toBe('Your target to reach 18% body fat and build muscle')
  })
  it('a body fat goal: the same limits as the server, and nothing scolded half typed', () => {
    expect(app.FAT_FLOOR).toEqual(server.FAT_FLOOR); expect(app.weightAtFat(78, 25, 18)).toBe(server.weightAtFat(78, 25, 18)); expect(app.stepsFor(FULL)).not.toContain('fat')
    const f = (now, goal, over = {}) => app.problem('fat', { ...FULL, goal: 'fat', ...over, fat: { now, goal } }, NOW)
    expect(f(25, 18)).toBeNull(); expect(f(null, null)).toBe(''); expect(f(2, null)).toBe(''); expect(f(25, 1)).toBe(''); expect(f(25, 8)).toMatch(/10%/); expect(f(30, 15, { sex: 'female' })).toMatch(/18%/)
    expect(f(20, 22)).toMatch(/under what you have/); expect(f(70, 20)).toMatch(/60%/); expect(f(9, 10)).toMatch(/already/); expect(f(30, 12, { heightCm: 185, weightKg: 75 })).toMatch(/healthy weight/)
    // Whatever the screen lets through, the server takes, and the other way round.
    for (const sex of ['male', 'female']) for (let now = 10; now <= 60; now += 2.5) for (let goal = 4; goal <= 60; goal += 2) {
      const a = { ...FULL, goal: 'fat', sex, fat: { now, goal } }
      expect([sex, now, goal, app.problem('fat', a, NOW) == null]).toEqual([sex, now, goal, !server.cleanSetup(a, NOW).error])
    }
    const r = says({ goal: 'fat', fat: { now: 25, goal: 18 } }); expect(r.way).toBe('At 18% you would weigh about 71 kg. At this pace that takes about 19 weeks.')
    expect(app.targetTitle({ goal: 'fat', fat: { goal: 18 } })).toBe('Your target to reach 18% body fat')
    expect(says({ goal: 'fat', fat: { now: 45, goal: 18 }, weightKg: 110 }).way).toMatch(/months/)
  })
  it('the health page: what each answer says, and when a doctor\'s word counts', () => {
    expect(app.healthFor('male').map(h => h[0])).not.toContain('pregnant'); expect(app.healthFor('female')).toHaveLength(9)
    const n = (health, doctorOk = false) => app.healthNote({ health, doctorOk })
    expect(app.CHEST_PAIN).toMatch(/999/); expect(n(['eating'])).toMatch(/calorie number/); expect(n(['heart'])).toMatch(/until your doctor is fine/); expect(n(['heart'], true)).toMatch(/as usual/); expect(n(['kidney'], true)).toMatch(/no protein number/)
    expect(app.canClear([])).toBe(false); expect(app.canClear(['heart'])).toBe(true); for (const h of ['eating', 'pregnant', 'doctor-advised-against']) expect(app.canClear(['heart', h])).toBe(false)
    const e = says({ health: ['eating'] }); expect(words(e)).not.toMatch(/\d/); expect(e.doctor).toMatch(/GP/)
    const k = says({ health: ['kidney'], doctorOk: true }); expect(k.doctor).toMatch(/protein/); expect(says({ health: ['heart'], doctorOk: true }).doctor).toBe('')
  })
  it('explains the number it shows', () => {
    expect(says({})).toEqual({ why: 'You burn about 2,340. About 400 less a day loses fat at a safe pace.', way: '', doctor: '', tune: 'Coach fine-tunes it from your real weight and food.' })
    const h = says({ health: ['heart'] }); expect(words(h)).toMatch(/won't cut your calories because of your health answers/); expect(h.doctor).toMatch(/see a doctor/); expect(h.tune).toBe('')
    const thin = says({ heightCm: 185, weightKg: 58 }); expect(words(thin)).toMatch(/at your weight/)
    const small = says({ sex: 'female', dob: '1960-01-01', heightCm: 150, weightKg: 50, days: 1 }); expect(words(small)).toMatch(/as far as is safe for you|would not be safe/)
    const p = says({ sex: 'female', health: ['pregnant'] }); expect(words(p)).not.toMatch(/\d/); expect(p.doctor).toMatch(/doctor or midwife/)
    expect(app.explain({ ...FULL, health: [] }, { targets: { kcal: 2000 }, held: null, fromPlan: true }).why).toMatch(/trainer/)
  })
})
