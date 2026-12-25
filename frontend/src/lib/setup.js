// The first setup's words and small rules (views/Setup.jsx). The server (api/setup.js) is the judge of
// every answer and works out every number; this only decides what to show and when to let someone go on.
// English only.
export const GOALS = [
  ['lose', 'Lose fat', 'Eat a little less than you burn, and keep your muscle.'],
  ['gain', 'Build muscle', 'Eat a little more than you burn, and train hard.'],
  ['recomp', 'Body recomp', 'Lose fat and build muscle at about the same weight.'],
  ['strength', 'Get stronger', 'Lift more, at about the same weight.'],
  ['general', 'General fitness', 'Feel fitter, at about the same weight.'],
  ['endurance', 'Endurance', 'Go for longer, at about the same weight.'],
]
/** "Your target to lose fat", "Your target for endurance". */
export const targetTitle = id => 'Your target ' + { lose: 'to lose fat', gain: 'to build muscle', recomp: 'for body recomp', strength: 'to get stronger', general: 'for general fitness', endurance: 'for endurance' }[id]
export const PLACES = [['full', 'Full gym'], ['basic', 'Basic gym'], ['home', 'Home, some kit'], ['none', 'Home, no kit']]
export const EXPERIENCE = [['new', 'New to lifting'], ['returning', 'Back after a break'], ['regular', 'Train regularly']]
export const JOBS = [['desk', 'Desk'], ['feet', 'On my feet'], ['heavy', 'Heavy work']]
export const MINUTES = [30, 45, 60, 90].map(m => [m, m + ' minutes'])
export const DAYS = [1, 2, 3, 4, 5, 6].map(n => [n, String(n)])
export const MEALS = [2, 3, 4, 5, 6].map(n => [n, String(n)])
export const INJURIES = [['knee', 'Knee'], ['shoulder', 'Shoulder'], ['lower-back', 'Lower back'], ['neck', 'Neck'], ['wrist', 'Wrist'], ['hip', 'Hip'], ['other', 'Something else']]
export const ALLERGIES = [['gluten', 'Gluten'], ['dairy', 'Dairy'], ['nuts', 'Nuts'], ['eggs', 'Eggs'], ['shellfish', 'Shellfish'], ['soy', 'Soy'], ['other', 'Something else']]
export const DIETS = [['non-veg', 'Everything'], ['halal', 'Halal'], ['veg', 'Vegetarian'], ['eggs', 'Vegetarian with eggs'], ['jain', 'Jain'], ['other', 'Something else']]
export const HEALTH = [['heart', 'Heart condition'], ['chest-pain', 'Chest pain when active'], ['diabetes', 'Diabetes'], ['blood-pressure', 'High blood pressure'], ['pregnant', 'Pregnant or breastfeeding'], ['medication', 'Regular medication'], ['doctor-advised-against', 'Told by a doctor not to exercise']]

export const STEPS = ['goal', 'old', 'about', 'training', 'injuries', 'allergies', 'food', 'health', 'target']
export const EMPTY = { goal: '', sex: '', dob: '', heightCm: null, weightKg: null, days: 3, minutes: 60, place: '', experience: '', job: '', injuries: [], allergies: [], diet: '', meals: 3, dislikes: '', health: [] }

/** Whole years, or null for no date. */
export function ageFrom(dob, now = new Date()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob || '')) return null
  const [y, m, d] = dob.split('-').map(Number)
  const early = now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)
  return now.getFullYear() - y - (early ? 1 : 0)
}
const within = (v, lo, hi) => typeof v === 'number' && v >= lo && v <= hi

/** What keeps someone on a step: '' for something not answered yet, a sentence for an answer that cannot be right, or null. */
export function problem(step, a, now = new Date()) {
  if (step === 'goal') return a.goal ? null : ''
  if (step === 'about') {
    const age = ageFrom(a.dob, now)
    if (age != null && (age > 100 || age < 0)) return 'Check the date of birth.'
    if (age != null && age < 18) return 'Fitrix is for people of 18 or over.'
    if (a.heightCm && !within(a.heightCm, 120, 230)) return a.heightCm >= 100 || String(a.heightCm).length > 2 ? 'Height must be 120 to 230 cm.' : ''
    if (a.weightKg && !within(a.weightKg, 35, 250)) return a.weightKg > 250 ? 'Weight must be 35 to 250 kg.' : ''
    return a.sex && age != null && a.heightCm && a.weightKg ? null : ''
  }
  if (step === 'training') return a.place && a.experience && a.job ? null : ''
  if (step === 'food') return a.diet ? null : ''
  return null
}
/** The furthest step someone may be on: the first with something missing. */
export const reach = (a, now) => { const i = STEPS.findIndex(s => problem(s, a, now) != null); return i < 0 ? STEPS.length - 1 : i }

export const toggle = (list, id) => (list.includes(id) ? list.filter(x => x !== id) : [...list, id])
export const daysNote = n => (n === 1 ? 'With one day, each muscle is trained once a week.' : `With ${n} days, each muscle can be trained twice a week.`)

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
  const doctor = a.health.length > 0
  if (r.held === 'pregnant') return { why: 'Your body needs something different right now, so Fitrix gives no calorie number.', doctor: 'Please ask your doctor or midwife how much to eat and how to train.', tune: '' }
  if (r.fromPlan) return { why: 'These numbers come from your trainer\'s plan.', doctor: doctor ? 'Please see a doctor before you start.' : '', tune: '' }
  // The floor or the weekly limit can leave less of a cut than the goal's usual one: say what it is.
  const cut = r.burn - r.targets.kcal
  const short = a.goal === 'lose' && !r.held && cut < 390
  const why = `You burn about ${n(r.burn)}${r.real ? ', going by your own weight and food' : ''}. ` + (r.held ? HELD[r.held] : short ? (cut > 0 ? `This is about ${n(cut)} less, as far as is safe for you.` : 'Going lower would not be safe for you, so the target matches that.') : WHY[a.goal])
  return { why, doctor: doctor ? 'Please see a doctor before you start.' : '', tune: doctor || r.real ? '' : 'Coach fine-tunes it from your real weight and food.' }
}
