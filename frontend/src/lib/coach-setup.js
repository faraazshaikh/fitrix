// What Coach needs to know before it makes a workout plan, taken from the first setup (views/Setup.jsx), so
// nobody answers the same questions twice. English only.
//
// What someone typed about an injury stays on their server, as the setup promises: only the body parts they
// ticked go along, and Coach asks in the chat for the rest. Health answers never go.
import { INJURIES, goalsOf } from './setup.js'

const GOAL_WORDS = { lose: 'lose fat', fat: 'lower body fat', gain: 'build muscle', recomp: 'lose fat and build muscle', strength: 'get stronger', general: 'general fitness', endurance: 'endurance' }
const goalFor = goals => {
  const has = g => goals.includes(g)
  if (has('gain') || has('recomp')) return 'muscle'
  if (has('lose') || has('fat')) return 'fatloss'
  return has('strength') ? 'strength' : has('endurance') ? 'endurance' : 'general'
}
// The library's own words for equipment. A full gym is everything.
const KIT = { full: [], basic: ['body weight', 'dumbbell', 'barbell', 'ez barbell', 'weight plate', 'cable', 'leverage machine'], home: ['body weight', 'dumbbell', 'band', 'resistance band'], none: ['body weight'] }
const PLACE_WORDS = { full: 'Full gym', basic: 'Basic gym', home: 'Home, with dumbbells and bands', none: 'Home, no kit' }

/** The training profile (S.coach.profile) the setup answers make. */
export function profileFromSetup(a) {
  const goals = goalsOf(a), hurt = INJURIES.filter(([k]) => k !== 'other' && (a.injuries || []).includes(k)).map(([, w]) => w.toLowerCase())
  return {
    goal: goalFor(goals), experience: a.experience, daysPerWeek: a.days, preferredDays: [], sessionMin: a.minutes, equipment: KIT[a.place] || [],
    limitations: hurt.length ? 'Old or current injury: ' + hurt.join(', ') + '.' : '', likes: '', dislikes: '', notes: 'Goals: ' + goals.map(g => GOAL_WORDS[g]).filter(Boolean).join(', ') + '.',
  }
}

/** Those answers in a few lines, to check before a plan is made of them. */
export function setupLines(a) {
  const goals = goalsOf(a).map(g => GOAL_WORDS[g]).filter(Boolean), hurt = INJURIES.filter(([k]) => k !== 'other' && (a.injuries || []).includes(k)).map(([, w]) => w)
  return [
    'Goal: ' + goals.join(', '), `${a.days} ${a.days === 1 ? 'day' : 'days'} a week, ${a.minutes} minutes`, PLACE_WORDS[a.place],
    { new: 'New to lifting', returning: 'Back after a break', regular: 'Training regularly' }[a.experience], hurt.length ? 'Careful with: ' + hurt.join(', ').toLowerCase() : null,
  ].filter(Boolean)
}

/** What to say about their health answers and an injury in their own words, or null. */
export function setupCare(a) {
  const health = a.health || []
  if (health.includes('doctor-advised-against')) return 'A doctor told you not to exercise. Please ask them before you start a new plan.'
  if (health.length && !a.doctorOk) return 'You ticked something in the health check. Ask your doctor before you start a new plan.'
  if ((a.injuries || []).includes('other')) return 'You also wrote about an injury in your setup. I don’t send that anywhere, so tell me here if it matters for training.'
  return null
}
