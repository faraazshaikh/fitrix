// The first setup's words and small rules (views/Setup.jsx). The server (api/setup.js) is the judge of
// every answer and works out every number; this only decides what to show and when to let someone go on.
// English only.
export const GOALS = [
  ['lose', 'Lose fat', 'Eat a little less than you burn, and keep your muscle.'],
  ['fat', 'Reach a body fat %', 'You say where you want to be. Fitrix works out the way there.'],
  ['gain', 'Build muscle', 'Eat a little more than you burn, and train hard.'],
  ['recomp', 'Body recomp', 'Lose fat and build muscle at about the same weight.'],
  ['strength', 'Get stronger', 'Lift more, at about the same weight.'],
  ['general', 'General fitness', 'Feel fitter, at about the same weight.'],
  ['endurance', 'Endurance', 'Go for longer, at about the same weight.'],
]
// Several goals at once: the same rules as api/setup.js, which decides.
export const goalsOf = a => (a.goals?.length ? a.goals : a.goal ? [a.goal] : [])
export function paceOf(goals) {
  const has = g => goals.includes(g), down = has('lose') || has('fat')
  if (has('recomp') || (down && has('gain'))) return 'recomp'
  return down ? 'lose' : has('gain') ? 'gain' : goals[0] || ''
}
export const mainGoal = goals => (goals.includes('fat') ? 'fat' : paceOf(goals))
/** A goal tapped on or off: the list in its own order, and the one that names the target. */
export function pickGoal(a, id) {
  const now = goalsOf(a), goals = GOALS.map(g => g[0]).filter(g => (g === id ? !now.includes(g) : now.includes(g)))
  return { goals, goal: mainGoal(goals) }
}
const label = id => GOALS.find(g => g[0] === id)[1]
/** The line under the goals: what the ones picked do together. */
export function goalNote(goals) {
  if (goals.length < 2) return goals.length ? GOALS.find(g => g[0] === goals[0])[2] : ''
  const pace = paceOf(goals), still = goals.filter(g => ['strength', 'general', 'endurance'].includes(g))
  if (still.length === goals.length) return 'Eat about what you burn.'
  const does = { recomp: 'A small cut, so you lose fat while you build muscle. It takes longer than losing fat alone.', lose: 'Eat a little less than you burn, and keep your muscle.', gain: 'Eat a little more than you burn, and train hard.' }[pace]
  const names = still.map((g, i) => (i ? label(g).toLowerCase() : label(g)))
  return does + (still.length ? ` ${names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names.at(-1) + ' don\'t' : names[0] + ' doesn\'t'} change your calories.` : '')
}
/** "Your target to lose fat", "Your target to reach 18% body fat". */
const named = a => (paceOf(goalsOf(a)) !== 'recomp' ? a.goal : a.goal === 'fat' ? 'fatMuscle' : goalsOf(a).includes('recomp') ? 'recomp' : 'loseMuscle')
export const targetTitle = a => 'Your target ' + { fatMuscle: `to reach ${a.fat?.goal}% body fat and build muscle`, loseMuscle: 'to lose fat and build muscle', fat: `to reach ${a.fat?.goal}% body fat`, lose: 'to lose fat', gain: 'to build muscle', recomp: 'for body recomp', strength: 'to get stronger', general: 'for general fitness', endurance: 'for endurance' }[named(a)]
export const PLACES = [['full', 'Full gym'], ['basic', 'Basic gym'], ['home', 'Home, some kit'], ['none', 'Home, no kit']]
export const EXPERIENCE = [['new', 'New to lifting'], ['returning', 'Back after a break'], ['regular', 'Train regularly']]
export const JOBS = [['desk', 'Desk'], ['feet', 'On my feet'], ['heavy', 'Heavy work']]
export const MINUTES = [30, 45, 60, 90].map(m => [m, m + ' minutes'])
export const DAYS = [1, 2, 3, 4, 5, 6].map(n => [n, String(n)])
export const MEALS = [2, 3, 4, 5, 6].map(n => [n, String(n)])
export const INJURIES = [['knee', 'Knee'], ['shoulder', 'Shoulder'], ['lower-back', 'Lower back'], ['neck', 'Neck'], ['wrist', 'Wrist'], ['hip', 'Hip'], ['other', 'Something else']]
export const ALLERGIES = [['gluten', 'Gluten'], ['dairy', 'Dairy'], ['nuts', 'Nuts'], ['eggs', 'Eggs'], ['shellfish', 'Shellfish'], ['soy', 'Soy'], ['other', 'Something else']]
export const DIETS = [['non-veg', 'Everything'], ['halal', 'Halal'], ['veg', 'Vegetarian'], ['eggs', 'Vegetarian with eggs'], ['jain', 'Jain'], ['other', 'Something else']]
export const HEALTH = [['heart', 'Heart condition'], ['blood-pressure', 'High blood pressure'], ['chest-pain', 'Chest pain, dizziness or fainting'], ['diabetes', 'Diabetes'], ['kidney', 'Kidney disease'], ['eating', 'Eating disorder, now or before'], ['pregnant', 'Pregnant or breastfeeding'], ['medication', 'Medicine for blood sugar, blood pressure or weight'], ['doctor-advised-against', 'Told by a doctor not to exercise']]
export const healthFor = sex => (sex === 'male' ? HEALTH.filter(h => h[0] !== 'pregnant') : HEALTH)
// What a doctor's "fine" does not change (api/setup.js NEVER_CLEARED).
const FIXED = ['eating', 'pregnant', 'doctor-advised-against']
export const canClear = health => health.length > 0 && !health.some(h => FIXED.includes(h))
// Straight under its row, where it cannot be missed.
export const CHEST_PAIN = 'Have this checked before you train. If it is happening now, call 999.'
export function healthNote(a) {
  const has = h => a.health.includes(h)
  if (has('eating') || has('pregnant')) return 'Fitrix won\'t give you a calorie number.'
  if (has('doctor-advised-against')) return 'Please don\'t start training until your doctor says you can. Fitrix won\'t cut your calories.'
  if (a.doctorOk && canClear(a.health)) return has('kidney') ? 'Fitrix sets your calories as usual, but no protein number.' : 'Fitrix sets your target as usual.'
  return a.health.length ? 'Fitrix won\'t cut your calories until your doctor is fine with it.' : 'Your answers stay on your own Fitrix server.'
}

// The body fat question comes only with that goal.
export const stepsFor = a => ['goal', 'old', 'about', ...(goalsOf(a).includes('fat') ? ['fat'] : []), 'training', 'injuries', 'allergies', 'food', 'health', 'target']
export const EMPTY = { goal: '', goals: [], sex: '', dob: '', heightCm: null, weightKg: null, days: 3, minutes: 60, place: '', experience: '', job: '', injuries: [], allergies: [], diet: '', meals: 3, dislikes: '', health: [], fat: { now: null, goal: null }, injuryNote: '', allergyNote: '', dietNote: '', doctorOk: false,
  // Only here, for the screens: "None" was tapped, and what was said about old data ('no', 'some' or 'seen').
  none: {}, old: '' }
export const NOTE = { injuries: 'injuryNote', allergies: 'allergyNote', food: 'dietNote' }

/** Whole years, or null for no date. */
export function ageFrom(dob, now = new Date()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob || '')) return null
  const [y, m, d] = dob.split('-').map(Number)
  const early = now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)
  return now.getFullYear() - y - (early ? 1 : 0)
}
const within = (v, lo, hi) => typeof v === 'number' && v >= lo && v <= hi

// The leanest goal (api/setup.js FAT_FLOOR), and the weight a body fat stands for with all the muscle kept.
export const FAT_FLOOR = { male: 10, female: 18 }
export const weightAtFat = (kg, now, goal) => Math.round(kg * (100 - now) / (100 - goal) * 10) / 10
const tooLean = floor => `Fitrix goes no lower than ${floor}%. Leaner than that needs a professional beside you.`
function fatProblem(a) {
  const { now, goal } = a.fat || {}, floor = FAT_FLOOR[a.sex] || 18
  if (now > 60) return 'Body fat now must be 60% or less.'
  // Half typed ("1" of "18") is not wrong yet.
  if (goal && goal < floor && goal >= 4) return tooLean(floor)
  if (now >= (floor > 10 ? 10 : 7) && now <= floor) return `You are already at the leanest Fitrix goes, ${floor}%. Pick another goal.`
  if (!(now >= floor) || !(goal >= floor)) return ''
  if (goal >= now) return 'Your goal must be under what you have now.'
  if (weightAtFat(a.weightKg, now, goal) / (a.heightCm / 100) ** 2 < 18.5) return 'That would be under a healthy weight for your height.'
  return null
}

/** What keeps someone on a step: '' for something not answered yet, a sentence for an answer that cannot be right, or null. */
export function problem(step, a, now = new Date()) {
  if (step === 'goal') {
    const goals = goalsOf(a), to = a.fat?.goal
    if (!goals.includes('fat')) return goals.length ? null : ''
    // Who someone is comes later, so only what is too lean for anybody is said here. "1" of "15" is not wrong yet.
    const floor = FAT_FLOOR[a.sex] || FAT_FLOOR.male
    if (!to || to < 4) return ''
    return to < floor ? tooLean(floor) : to >= 60 ? 'Your goal must be under 60%.' : null
  }
  if (step === 'about') {
    const age = ageFrom(a.dob, now)
    if (age != null && (age > 100 || age < 0)) return 'Check the date of birth.'
    if (age != null && age < 18) return 'Fitrix is for people of 18 or over.'
    if (a.heightCm && !within(a.heightCm, 120, 230)) return a.heightCm >= 100 || String(a.heightCm).length > 2 ? 'Height must be 120 to 230 cm.' : ''
    if (a.weightKg && !within(a.weightKg, 35, 250)) return a.weightKg > 250 ? 'Weight must be 35 to 250 kg.' : ''
    return a.sex && age != null && a.heightCm && a.weightKg ? null : ''
  }
  if (step === 'training') return a.place && a.experience && a.job ? null : ''
  if (step === 'old') return a.old ? null : ''
  if (step === 'fat') return fatProblem(a)
  if (step === 'food') return a.diet && (a.diet !== 'other' || a.dietNote.trim()) ? null : ''
  if (step === 'injuries' || step === 'allergies' || step === 'health') {
    if (!a[step].length) return a.none[step] ? null : ''
    return !a[step].includes('other') || a[NOTE[step]].trim() ? null : ''
  }
  return null
}
/** The furthest step someone may be on: the first with something missing. */
export const reach = (a, now) => { const l = stepsFor(a), i = l.findIndex(s => problem(s, a, now) != null); return i < 0 ? l.length - 1 : i }

export const toggle = (list, id) => (list.includes(id) ? list.filter(x => x !== id) : [...list, id])
export const DAYS_NOTE = 'Put the days you really train now, not the plan. They set your calories.'

const n = v => Number(v).toLocaleString('en-GB')
const WHY = {
  lose: 'About 400 less a day loses fat at a safe pace.', gain: 'About 300 more a day builds muscle without much fat.',
  recomp: 'A little less loses fat while you still build muscle.', strength: 'Eating the same keeps you fuelled to lift more.',
  general: 'Eating the same keeps your weight steady.', endurance: 'Eating the same keeps you fuelled to go longer.',
}
const HELD = {
  health: 'Your target matches that. Fitrix won\'t cut your calories because of your health answers.',
  thin: 'Your target matches that. Fitrix won\'t cut your calories at your weight.',
  paused: 'Your target matches that. Cuts are on hold for now, after what you shared with Coach.',
}
/** The lines under the target: { why, doctor, tune }. `r` is the server's answer (POST /api/setup/preview). */
export function explain(a, r) {
  const doctor = a.health.length > 0 && !a.doctorOk
  if (r.held === 'eating') return { why: 'Counting calories can make things harder, so Fitrix gives no number.', doctor: 'Please talk to your GP about food and training.', tune: '' }
  if (r.held === 'pregnant') return { why: 'Your body needs something different right now, so Fitrix gives no calorie number.', doctor: 'Please ask your doctor or midwife how much to eat and how to train.', tune: '' }
  if (r.fromPlan) return { why: 'These numbers come from your trainer\'s plan.', doctor: doctor ? 'Please see a doctor before you start.' : '', tune: '' }
  // The floor or the weekly limit can leave less of a cut than the goal's usual one: say what it is.
  const cut = r.burn - r.targets.kcal
  const pace = paceOf(goalsOf(a)), short = pace === 'lose' && !r.held && cut < 390
  const why = `You burn about ${n(r.burn)}${r.real ? ', going by your own weight and food' : ''}. ` + (r.held ? HELD[r.held] + (r.held === 'health' && canClear(a.health) ? ' If your doctor is fine with your goal, go back and tick that.' : '') : short ? (cut > 0 ? `This is about ${n(cut)} less, as far as is safe for you.` : 'Going lower would not be safe for you, so the target matches that.') : WHY[pace])
  const f = r.fat, long = f?.weeks >= 26
  const way = f ? `At ${f.goal}% you would weigh about ${Math.round(f.toKg)} kg${pace === 'recomp' ? ', or a little more with new muscle' : ''}.` + (f.weeks ? ` At this pace that takes about ${long ? Math.round(f.weeks / 4.345) + ' months' : f.weeks === 1 ? 'a week' : f.weeks + ' weeks'}.${pace === 'recomp' ? ' Without the muscle goal it goes faster.' : ''}` : '') : ''
  if (r.noProtein) return { why, way, doctor: 'Please ask your doctor or kidney dietitian how much protein is right for you.', tune: '' }
  return { why, way, doctor: doctor ? 'Please see a doctor before you start.' : '', tune: doctor || r.real ? '' : 'Coach fine-tunes it from your real weight and food.' }
}
