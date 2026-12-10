// The trainee intake form's pure helpers (views/TraineeIntake.jsx). The server (api/intake.js) is the
// judge of every answer; these only decide what to show, when to let someone move on, and what to send.
// English only.

export const PAGES = ['About you', 'Training', 'Health', 'Food', 'Agree']

export const GOALS = [['strength', 'Get stronger'], ['muscle', 'Build muscle'], ['general', 'General fitness'], ['fatloss', 'Lose fat'], ['endurance', 'Endurance']]
export const GYMS = [['full', 'Full gym'], ['basic', 'Basic gym'], ['home', 'Home, some kit'], ['none', 'No equipment']]
export const EXPERIENCE = [['new', 'New to lifting'], ['returning', 'Coming back after a break'], ['regular', 'Training regularly']]
export const JOBS = [['desk', 'Desk job'], ['feet', 'On my feet'], ['heavy', 'Heavy physical work']]
export const MINUTES = [30, 45, 60, 90]
export const INJURIES = [['knee', 'Knee'], ['shoulder', 'Shoulder'], ['lower-back', 'Lower back'], ['neck', 'Neck'], ['wrist', 'Wrist'], ['hip', 'Hip'], ['other', 'Something else']]
export const ALLERGIES = [['gluten', 'Gluten'], ['dairy', 'Dairy'], ['nuts', 'Nuts'], ['eggs', 'Eggs'], ['shellfish', 'Shellfish'], ['soy', 'Soy'], ['other', 'Something else']]
export const SAFETY = [
  ['doctor-advised-against', 'A doctor has advised me against exercise'],
  ['heart', 'I have a heart condition'],
  ['chest-pain', 'I get chest pain when I exert myself'],
  ['diabetes', 'I have diabetes'],
  ['blood-pressure', 'I have high blood pressure'],
  ['pregnant', 'I am pregnant'],
  ['medication', 'I take regular medication']
]
export const DIETS = [['veg', 'Vegetarian'], ['eggs', 'Vegetarian with eggs'], ['non-veg', 'Eat everything'], ['halal', 'Halal'], ['jain', 'Jain'], ['other', 'Something else']]

export function emptyForm(profile = {}) {
  return {
    dob: '', sex: '', heightCm: profile.heightCm || '', weightKg: profile.weightKg || '',
    goal: '', targetKg: '', targetWeeks: '', days: 3, minutes: 60, gym: '', experience: '', job: '',
    injuries: [], allergies: [], safety: [], diet: '', meals: 4,
    safetyDetails: '', dislikes: '', anythingElse: '',
    trainer: false, adult: false, ai: false
  }
}

/** Whole years from a date of birth ("2000-05-01") to today, or null. */
export function ageFrom(dob, now = new Date()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob || '')) return null
  const [y, m, d] = dob.split('-').map(Number)
  const born = new Date(Date.UTC(y, m - 1, d))
  if (born.getUTCFullYear() !== y || born.getUTCMonth() !== m - 1 || born.getUTCDate() !== d) return null
  let age = now.getUTCFullYear() - y
  if (now.getUTCMonth() < m - 1 || (now.getUTCMonth() === m - 1 && now.getUTCDate() < d)) age -= 1
  return age
}

const num = v => (v === '' || v == null ? NaN : Number(v))
const inR = (v, lo, hi) => Number.isFinite(v) && v >= lo && v <= hi

/** What stops someone moving on from page `i` (0 to 4): a short sentence, or null. */
export function pageProblem(f, i, now = new Date()) {
  if (i === 0) {
    const age = ageFrom(f.dob, now)
    if (age === null) return 'Add your date of birth.'
    if (age < 18) return 'You need to be 18 or over to use this.'
    if (!inR(num(f.heightCm), 100, 250)) return 'Height should be between 100 and 250 cm.'
    if (!inR(num(f.weightKg), 25, 400)) return 'Weight should be between 25 and 400 kg.'
  }
  if (i === 1) {
    if (!f.goal) return 'Choose a goal.'
    const hasKg = f.targetKg !== '' && f.targetKg != null
    const hasWeeks = f.targetWeeks !== '' && f.targetWeeks != null
    if (hasKg !== hasWeeks) return 'Give both how much and by when, or leave the target empty.'
    if (hasKg && !inR(num(f.targetKg), 0.5, 60)) return 'The target should be between 0.5 and 60 kg.'
    if (hasWeeks && !(Number.isInteger(num(f.targetWeeks)) && inR(num(f.targetWeeks), 1, 104))) return 'Weeks should be a whole number from 1 to 104.'
    if (!f.gym) return 'Choose where you train.'
    if (!f.experience) return 'Choose your experience.'
    if (!f.job) return 'Choose how active your job is.'
  }
  if (i === 3 && !f.diet) return 'Choose how you eat.'
  if (i === 4) {
    if (!f.trainer) return 'Your trainer needs your agreement to see these answers.'
    if (!f.adult) return 'Confirm you are 18 or over.'
  }
  return null
}

/** True when any safety question was answered yes: the screen then says to see a doctor first. */
export const needsDoctor = f => f.safety.length > 0

/** The body for POST /api/intake. */
export function toBody(f) {
  const hasTarget = f.targetKg !== '' && f.targetWeeks !== ''
  return {
    answers: {
      dob: f.dob, sex: f.sex || '', heightCm: num(f.heightCm), weightKg: num(f.weightKg), goal: f.goal,
      target: hasTarget ? { kg: num(f.targetKg), weeks: num(f.targetWeeks) } : null,
      days: f.days, minutes: f.minutes, gym: f.gym, experience: f.experience, job: f.job,
      injuries: f.injuries, allergies: f.allergies, safety: f.safety, diet: f.diet, meals: f.meals
    },
    safetyDetails: f.safetyDetails, dislikes: f.dislikes, anythingElse: f.anythingElse,
    consent: { trainer: !!f.trainer, adult: !!f.adult, ai: !!f.ai }
  }
}

/** The form again from what GET /api/intake returns, so a saved intake can be edited. */
export function fromServer(intake, profile = {}) {
  const base = emptyForm(profile)
  if (!intake || !intake.answers) return base
  const a = intake.answers
  const n = intake.notes || {}
  const c = intake.consent || {}
  return {
    ...base, dob: a.dob || '', sex: a.sex || '', heightCm: a.heightCm ?? '', weightKg: a.weightKg ?? '', goal: a.goal || '',
    targetKg: a.target ? a.target.kg : '', targetWeeks: a.target ? a.target.weeks : '', days: a.days || 3, minutes: a.minutes || 60,
    gym: a.gym || '', experience: a.experience || '', job: a.job || '', injuries: a.injuries || [], allergies: a.allergies || [],
    safety: a.safety || [], diet: a.diet || '', meals: a.meals || 4,
    safetyDetails: n.safetyDetails || '', dislikes: n.dislikes || '', anythingElse: n.anythingElse || '',
    trainer: !!c.trainer, adult: !!c.adult, ai: !!c.ai
  }
}

/** Add or remove one tick. */
export const toggle = (list, id) => (list.includes(id) ? list.filter(x => x !== id) : [...list, id])

/** One line about what the days a week mean for the plan, shown under the days stepper. */
export function daysNote(days) {
  if (days <= 1) return 'One day a week trains everything once. Two or more days lets each muscle be trained twice.'
  if (days === 2) return 'Full body on both days, so every muscle is trained twice a week.'
  if (days === 3) return 'Full body three times a week, so every muscle is trained twice or more.'
  if (days === 4) return 'Upper body and lower body, each twice a week.'
  if (days === 5) return 'Upper, lower, push, pull and legs, so every muscle is trained twice.'
  return 'Push, pull and legs, each twice a week.'
}
