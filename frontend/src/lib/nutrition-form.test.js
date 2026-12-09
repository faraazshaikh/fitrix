import { describe, expect, it } from 'vitest'
import { emptyForm, formFromPlan, inputsOf, bodyOf, previewReady, targetLine, refusal, blankMeal } from './nutrition-form.js'

const filled = () => ({ ...emptyForm(70), sex: 'female', age: '28', heightCm: '165', goal: 'lose', meals: [{ ...blankMeal(), name: ' Breakfast ', itemsText: ' oats \n\n banana ', time: ' 08:00 ', kcal: '450' }, blankMeal()] })

describe('nutrition form', () => {
  it('starts empty, with the last weigh-in as the weight', () => {
    const f = emptyForm(81.5)
    expect(f.weightKg).toBe('81.5')
    expect(previewReady(f)).toBe(false)
    expect(emptyForm().weightKg).toBe('')
  })

  it('is ready for a preview once sex, age, height and weight are typed', () => {
    expect(previewReady(filled())).toBe(true)
    expect(previewReady({ ...filled(), age: '' })).toBe(false)
    expect(previewReady({ ...filled(), sex: '' })).toBe(false)
  })

  it('turns the form into the request: numbers, trimmed meals, empty meals dropped', () => {
    const b = bodyOf(filled())
    expect(b.inputs).toEqual({ sex: 'female', age: 28, heightCm: 165, weightKg: 70, activity: 'moderate', goal: 'lose' })
    expect(b.meals).toEqual([{ name: 'Breakfast', time: '08:00', items: ['oats', 'banana'], kcal: 450 }])
    expect(b).not.toHaveProperty('targets')
  })

  it('sends body fat and the calorie change only when typed, and no change for maintain', () => {
    expect(inputsOf({ ...filled(), bodyFat: '18,5', adjust: '-350' })).toMatchObject({ bodyFat: 18.5, adjust: -350 })
    expect(inputsOf({ ...filled(), goal: 'maintain', adjust: '-350' })).not.toHaveProperty('adjust')
    expect(inputsOf(filled())).not.toHaveProperty('bodyFat')
  })

  it('edits a saved plan: ids are kept so the trainee\'s ticks still match', () => {
    const plan = { inputs: { sex: 'male', age: 30, heightCm: 180, weightKg: 80, activity: 'high', goal: 'gain', adjust: 300 }, note: 'n', meals: [{ id: 'abc', name: 'Lunch', items: ['rice', 'chicken'], kcal: 700 }] }
    const f = formFromPlan(plan)
    expect(f).toMatchObject({ sex: 'male', age: '30', goal: 'gain', adjust: '300', note: 'n' })
    expect(f.meals[0]).toMatchObject({ id: 'abc', itemsText: 'rice\nchicken', kcal: '700' })
    expect(bodyOf(f).meals).toEqual([{ id: 'abc', name: 'Lunch', items: ['rice', 'chicken'], kcal: 700 }])
    expect(formFromPlan(null, 60).weightKg).toBe('60')
  })

  it('words the targets and the server\'s refusals', () => {
    expect(targetLine({ kcal: 2150, protein: 126, carbs: 240, fat: 70 })).toBe('2,150 kcal · protein 126 g · carbs 240 g · fat 70 g')
    expect(refusal({ data: { code: 'kcal-floor' } })).toMatch(/safe minimum/)
    expect(refusal({ data: { code: 'loss-rate' } })).toMatch(/1% of body weight/)
    expect(refusal({ message: 'boom' })).toBe('boom')
    expect(refusal(null)).toBe('Could not save the plan.')
  })
})
