import { describe, it, expect } from 'vitest'
import { emptyForm, ageFrom, pageProblem, toBody, fromServer, toggle, needsDoctor, daysNote } from './intake-form.js'

const NOW = new Date(Date.UTC(2026, 11, 10))
const filled = (over = {}) => ({ ...emptyForm(), dob: '1999-05-01', heightCm: 172, weightKg: 60, goal: 'muscle', gym: 'full', experience: 'regular', job: 'desk', diet: 'non-veg', trainer: true, adult: true, ...over })

describe('ageFrom', () => {
  it('counts whole years and refuses impossible dates', () => {
    expect(ageFrom('1999-05-01', NOW)).toBe(27)
    expect(ageFrom('2008-12-11', NOW)).toBe(17)
    expect(ageFrom('2008-12-10', NOW)).toBe(18)
    expect(ageFrom('2000-02-30', NOW)).toBeNull()
    expect(ageFrom('', NOW)).toBeNull()
  })
})

describe('pageProblem', () => {
  it('holds each page to what the server needs', () => {
    expect(pageProblem(emptyForm(), 0, NOW)).toMatch(/date of birth/)
    expect(pageProblem(filled({ dob: '2012-01-01' }), 0, NOW)).toMatch(/18/)
    expect(pageProblem(filled({ heightCm: 90 }), 0, NOW)).toMatch(/Height/)
    expect(pageProblem(filled(), 0, NOW)).toBeNull()
    expect(pageProblem(filled({ goal: '' }), 1, NOW)).toMatch(/goal/)
    expect(pageProblem(filled({ targetKg: 5 }), 1, NOW)).toMatch(/both/)
    expect(pageProblem(filled({ targetKg: 5, targetWeeks: 12 }), 1, NOW)).toBeNull()
    expect(pageProblem(filled({ diet: '' }), 3, NOW)).toMatch(/eat/)
    expect(pageProblem(filled({ trainer: false }), 4, NOW)).toMatch(/trainer/)
    expect(pageProblem(filled({ adult: false }), 4, NOW)).toMatch(/18/)
    expect(pageProblem(filled(), 4, NOW)).toBeNull()
  })
})

describe('toBody and fromServer', () => {
  it('round-trips, and leaves the target out when empty', () => {
    const b = toBody(filled({ injuries: ['knee'], allergies: ['dairy'], dislikes: 'okra' }))
    expect(b.answers.target).toBeNull()
    expect(b.answers.injuries).toEqual(['knee'])
    expect(b.dislikes).toBe('okra')
    expect(b.consent).toEqual({ trainer: true, adult: true, ai: false })
    const back = fromServer({ answers: { ...b.answers, target: { kg: 4, weeks: 16 } }, notes: { dislikes: 'okra' }, consent: b.consent })
    expect(back.targetKg).toBe(4)
    expect(back.targetWeeks).toBe(16)
    expect(back.dislikes).toBe('okra')
    expect(fromServer(null).days).toBe(3)
  })
})

describe('small helpers', () => {
  it('toggle adds and removes', () => {
    expect(toggle(['knee'], 'hip')).toEqual(['knee', 'hip'])
    expect(toggle(['knee', 'hip'], 'knee')).toEqual(['hip'])
  })
  it('needsDoctor is true on any yes', () => {
    expect(needsDoctor(filled())).toBe(false)
    expect(needsDoctor(filled({ safety: ['heart'] }))).toBe(true)
  })
  it('daysNote says what the days mean', () => {
    expect(daysNote(3)).toMatch(/Full body three times/)
    expect(daysNote(4)).toMatch(/Upper body and lower body/)
  })
})
