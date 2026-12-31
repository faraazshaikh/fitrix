import { describe, expect, it } from 'vitest'
import { forGoal, paceText, verdict } from './diet.js'
const C = (name, from, to, kcal, over = {}) => ({ id: name + from, name, slot: 'lunch', unit: 'g', from, to, kcal, p: 1, ...over })
const A = over => ({ state: 'change', kcal: 2240, p: 140, totals: { kcal: 2500, p: 100 }, after: { kcal: 2230, p: 139.6 }, changes: [], over: 0, under: 0, proteinShort: 0, ideas: [], unknownProtein: 0, pace: -0.1, paceAfter: -0.41, ...over })
const all = v => v.lines.join(' ')
describe('what the diet screen says', () => {
  it('the goal in words', () => { expect(forGoal({ id: 'fat', fat: 15 })).toBe('To reach 15% body fat'); expect(forGoal({ id: 'recomp' })).toBe('For your body recomp'); expect(forGoal(null)).toBe('For your target') })
  it('the pace, never a false precision', () => { expect(paceText(-0.41)).toBe('lose about 0.4 kg a week'); expect(paceText(0.09)).toBe('gain about 0.1 kg a week'); expect(paceText(0.05)).toBe('stay about the same weight'); expect(paceText(null)).toBe('') })
  it('what to cut and what to add, apart, and which meal when a food is there twice', () => {
    const v = verdict(A({ changes: [C('Rice', 150, 80, -91), C('Chapati', 3, 1.5, -109, { unit: 'serving', unitName: 'chapati' }), C('Chapati', 4, 3, -73, { unit: 'serving', unitName: 'chapati', slot: 'dinner' }), C('Chicken', 200, 300, 150)] }), { id: 'lose' })
    expect(v.title).toBe('To lose fat'); expect(v.cut.map(c => [c.text, c.kcal])).toEqual([['Rice, 150 to 80 g', '−91'], ['Chapati at lunch, 3 to 1.5 chapatis', '−109'], ['Chapati at dinner, 4 to 3 chapatis', '−73']])
    expect(v.add.map(c => c.text)).toEqual(['Chicken, 200 to 300 g']); expect(all(v)).toBe('Then you eat 2,230 a day, with 140 g protein, and lose about 0.4 kg a week.'); expect(v.action).toBe('apply')
  })
  it('what is left over once nothing in it can be changed further', () => {
    expect(all(verdict(A({ state: 'more-protein', proteinShort: 84, under: 562, ideas: ['paneer', 'curd', 'dal'] }), null))).toBe('There is room for about 562 more, and you are about 84 g short of protein. Add a protein food, such as paneer, curd or dal.')
    expect(all(verdict(A({ state: 'more-protein', proteinShort: 30 }), null))).toContain('Swap something for a protein food.')
    expect(all(verdict(A({ state: 'over', over: 300 }), null))).toContain('about 300 over. Leave one food out'); expect(all(verdict(A({ state: 'over', over: 800, leaveOut: { name: 'Gulab jamun', kcal: 920 } }), null))).toContain('Leaving out Gulab jamun takes off 920 more.'); expect(all(verdict(A({ state: 'under', under: 400 }), null))).toContain('about 400 under')
    expect(all(verdict(A({ tooLittle: true }), null))).toContain('very little food')
  })
  it('fits, no cuts, no goal yet, no advice', () => {
    expect(verdict(A({ state: 'fits', pace: -0.36 }), { id: 'lose' })).toMatchObject({ title: 'This fits your goal', lines: ['Nothing to change. You would lose about 0.4 kg a week.'], action: null })
    expect(all(verdict(A({ state: 'no-cut', over: 700 }), null))).toBe('This is over your target, but Fitrix suggests no cuts for you now.')
    expect(verdict({ state: 'no-target', totals: {} }).action).toBe('setup'); expect(all(verdict({ state: 'silent' }))).not.toMatch(/\d/); expect(verdict({ state: 'empty' }).title).toBe('')
  })
})
