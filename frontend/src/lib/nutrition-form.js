// The trainer's nutrition form, as plain functions (components/NutritionTrainer.jsx). The server
// works out the targets and decides what is allowed (api/nutrition.js); this only turns what is
// typed into the request body, and a saved plan back into something to edit.
// Trainer screens are English-only, like the admin dashboard.

export const ACTIVITIES = [
  { value: 'none', label: 'Little or no exercise' },
  { value: 'light', label: '1 to 3 times a week' },
  { value: 'moderate', label: '3 to 5 times a week' },
  { value: 'high', label: '6 to 7 times a week' },
  { value: 'extreme', label: 'Twice a day or a physical job' },
]
export const GOALS = [
  { value: 'lose', label: 'Lose fat' },
  { value: 'maintain', label: 'Maintain' },
  { value: 'gain', label: 'Gain muscle' },
]
// What each goal may move the daily calories by (the server's ranges), and the default.
export const ADJUST = { lose: { def: -400, min: -500, max: -300 }, maintain: { def: 0, min: 0, max: 0 }, gain: { def: 300, min: 250, max: 500 } }

const num = s => { const n = typeof s === 'number' ? s : parseFloat(String(s).replace(',', '.')); return Number.isFinite(n) ? n : null }

/** A form with nothing typed yet. `weightKg` is the trainee's last weigh-in, when there is one. */
export const emptyForm = (weightKg = null) => ({
  sex: '', age: '', heightCm: '', weightKg: weightKg != null ? String(weightKg) : '', activity: 'moderate',
  goal: 'maintain', adjust: '', bodyFat: '', note: '', meals: [blankMeal()],
})

let counter = 0
export const blankMeal = () => ({ key: 'm' + ++counter, id: '', name: '', time: '', itemsText: '', kcal: '' })

/** The form for a plan that was saved before, so it can be edited. */
export function formFromPlan(plan, weightKg = null) {
  if (!plan) return emptyForm(weightKg)
  const i = plan.inputs
  return {
    sex: i.sex, age: String(i.age), heightCm: String(i.heightCm), weightKg: String(i.weightKg), activity: i.activity, goal: i.goal,
    adjust: i.adjust != null ? String(i.adjust) : '', bodyFat: i.bodyFat != null ? String(i.bodyFat) : '', note: plan.note || '',
    meals: plan.meals.map(m => ({ key: 'm' + ++counter, id: m.id, name: m.name, time: m.time || '', itemsText: m.items.join('\n'), kcal: m.kcal != null ? String(m.kcal) : '' })),
  }
}

/** `inputs` for the server from the form, leaving out what was not typed. The server checks them. */
export function inputsOf(f) {
  const out = { sex: f.sex, age: num(f.age), heightCm: num(f.heightCm), weightKg: num(f.weightKg), activity: f.activity, goal: f.goal }
  if (String(f.bodyFat).trim() !== '') out.bodyFat = num(f.bodyFat)
  if (String(f.adjust).trim() !== '' && f.goal !== 'maintain') out.adjust = num(f.adjust)
  return out
}

/** The whole request body for saving. Empty meals are left out; the server needs one or more. */
export function bodyOf(f) {
  const meals = f.meals.map(m => ({
    ...(m.id ? { id: m.id } : {}),
    name: m.name.trim(),
    ...(m.time.trim() ? { time: m.time.trim() } : {}),
    items: m.itemsText.split('\n').map(x => x.trim()).filter(Boolean),
    ...(String(m.kcal).trim() !== '' && num(m.kcal) != null ? { kcal: num(m.kcal) } : {}),
  })).filter(m => m.name || m.items.length)
  return { inputs: inputsOf(f), note: f.note.trim(), meals }
}

/** True when the preview can be asked for: every number the maths needs has been typed. */
export const previewReady = f => {
  const i = inputsOf(f)
  return !!i.sex && [i.age, i.heightCm, i.weightKg].every(v => v != null)
}

/** "2,150 kcal  ·  P 126 g  ·  C 240 g  ·  F 70 g". */
export const targetLine = t => `${t.kcal.toLocaleString('en-GB')} kcal · protein ${t.protein} g · carbs ${t.carbs} g · fat ${t.fat} g`

/** The server's refusal code in words a trainer can act on. */
export function refusal(e) {
  switch (e?.data?.code) {
    case 'kcal-floor': return 'That deficit takes the daily calories under the safe minimum (1,200 for women, 1,500 for men). Pick a smaller deficit or a different goal.'
    case 'loss-rate': return 'That loses more than 1% of body weight a week. Pick a smaller deficit.'
    case 'meals': return e.message || 'Check the meals: each needs a name and at least one item.'
    case 'adjust': return e.message || 'That calorie change is outside the range for this goal.'
    default: return e?.message || 'Could not save the plan.'
  }
}
