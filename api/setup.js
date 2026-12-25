// The first setup (Dec 2026): a person says what they want, a few facts about themselves, and what to
// keep in mind (injuries, allergies, food, health), and the server works out their daily targets. Kept in
// their own diary file as `setup`, so it is backed up, reset and deleted with the diary, and neither a
// partner nor a trainer is ever handed it. Pure functions over that document (test/setup.test.js).
//
// The numbers are worked out here, never taken from the phone and never by an AI. What no answer can talk
// round: under 18 is refused; nobody who ticks a health question, or whose BMI is under 18.5, gets a
// calorie cut; someone pregnant or breastfeeding gets no calorie target at all; and a cut stays above
// nutrition.js FLOOR_KCAL and under its weekly loss.
import { FLOOR_KCAL, MAX_LOSS_PCT_PER_WEEK, restingEnergy, splitKcal } from './nutrition.js';
import { DEFAULT_WATER_ML } from './diary.js';

export const SETUP_VERSION = 1;
export const GOALS = ['lose', 'gain', 'recomp', 'strength', 'general', 'endurance'];
export const PLACES = ['full', 'basic', 'home', 'none'];
export const EXPERIENCE = ['new', 'returning', 'regular'];
export const JOBS = ['desk', 'feet', 'heavy'];
export const MINUTES = [30, 45, 60, 90];
export const INJURIES = ['knee', 'shoulder', 'lower-back', 'neck', 'wrist', 'hip', 'other'];
export const ALLERGIES = ['gluten', 'dairy', 'nuts', 'eggs', 'shellfish', 'soy', 'other'];
export const DIETS = ['non-veg', 'halal', 'veg', 'eggs', 'jain', 'other'];
export const HEALTH = ['heart', 'chest-pain', 'diabetes', 'blood-pressure', 'pregnant', 'medication', 'doctor-advised-against'];
export const THIN_BMI = 18.5;
const KCAL_PER_KG_FAT = 7700;

// Coach knows four goals (coach-brain.js GOALS): the last three hold the weight.
const COACH_GOAL = { lose: 'lose', gain: 'gain', recomp: 'recomp', strength: 'maintain', general: 'maintain', endurance: 'maintain' };
// What each goal moves from the burn. Recomposition is a share of it, the one Coach steers to.
const change = (goal, burn) => ({ lose: -400, gain: 300, recomp: -0.05 * burn }[goal] || 0);
// The activity factors of body-calc.js ACTIVITY_LEVELS, from "light" up: days a week, and one step more
// for heavy work.
const FACTORS = [1.375, 1.55, 1.725, 1.9];
const factorOf = a => FACTORS[(a.days <= 3 ? 0 : a.days <= 5 ? 1 : 2) + (a.job === 'heavy' ? 1 : 0)];

const record = x => !!x && typeof x === 'object' && !Array.isArray(x);
const bad = (error, code) => ({ error, code });
const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);
const within = (v, lo, hi) => num(v) >= lo && num(v) <= hi;
const ticks = (v, list) => (v == null ? [] : !Array.isArray(v) || v.some(x => !list.includes(x)) ? null : list.filter(x => v.includes(x)));
// eslint-disable-next-line no-control-regex
const words = (v, n) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n) : '');

/** Whole years on `now`, or null for a date that does not exist. */
export function ageOf(dob, now = Date.now()) {
  if (typeof dob !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dob)) return null;
  const born = new Date(dob + 'T00:00:00Z'), t = new Date(now);
  if (Number.isNaN(born.getTime()) || born.toISOString().slice(0, 10) !== dob) return null;
  const before = t.getUTCMonth() < born.getUTCMonth() || (t.getUTCMonth() === born.getUTCMonth() && t.getUTCDate() < born.getUTCDate());
  return t.getUTCFullYear() - born.getUTCFullYear() - (before ? 1 : 0);
}

/** The answers as they are kept, or { error, code }. Closed lists and numbers, plus one short line of dislikes. */
export function cleanSetup(raw, now = Date.now()) {
  if (!record(raw)) return bad('answers missing', 'answers');
  if (!GOALS.includes(raw.goal)) return bad('choose a goal', 'goal');
  if (raw.sex !== 'male' && raw.sex !== 'female') return bad('choose male or female', 'sex');
  const age = ageOf(raw.dob, now);
  if (age == null || age > 100) return bad('check the date of birth', 'dob');
  if (age < 18) return bad('Fitrix is for people of 18 or over', 'adult');
  if (!within(raw.heightCm, 120, 230)) return bad('height must be 120 to 230 cm', 'height');
  if (!within(raw.weightKg, 35, 250)) return bad('weight must be 35 to 250 kg', 'weight');
  if (!Number.isInteger(raw.days) || !within(raw.days, 1, 6)) return bad('days a week must be 1 to 6', 'days');
  if (!MINUTES.includes(raw.minutes)) return bad('choose how long you train', 'minutes');
  if (!PLACES.includes(raw.place)) return bad('choose where you train', 'place');
  if (!EXPERIENCE.includes(raw.experience)) return bad('choose your experience', 'experience');
  if (!JOBS.includes(raw.job)) return bad('choose your job', 'job');
  if (!DIETS.includes(raw.diet)) return bad('choose a dietary preference', 'diet');
  if (!Number.isInteger(raw.meals) || !within(raw.meals, 2, 6)) return bad('meals a day must be 2 to 6', 'meals');
  const injuries = ticks(raw.injuries, INJURIES), allergies = ticks(raw.allergies, ALLERGIES), health = ticks(raw.health, HEALTH);
  if (!injuries) return bad('injuries must come from the list', 'injuries');
  if (!allergies) return bad('allergies must come from the list', 'allergies');
  if (!health) return bad('the health answers must come from the list', 'health');
  return {
    answers: {
      goal: raw.goal, sex: raw.sex, dob: raw.dob, heightCm: Math.round(raw.heightCm * 10) / 10, weightKg: Math.round(raw.weightKg * 10) / 10,
      days: raw.days, minutes: raw.minutes, place: raw.place, experience: raw.experience, job: raw.job,
      injuries, allergies, diet: raw.diet, meals: raw.meals, dislikes: words(raw.dislikes, 200), health,
    },
  };
}

const bmi = (kg, cm) => kg / (cm / 100) ** 2;

/**
 * The daily targets for cleaned answers: { targets, burn, real, held }. `targets` is null for someone
 * pregnant or breastfeeding. `held` says why a goal that cuts does not: 'health', 'thin' or 'paused' (Coach
 * holds cuts after what the person shared, and answering the setup again is no way round it). `expenditure` is what coach-brain.js worked out from weigh-ins and food, used instead of the formula once it is sure.
 */
export function workOut(a, { expenditure = null, paused = false, now = Date.now() } = {}) {
  const real = !!(expenditure && (expenditure.confidence === 'high' || expenditure.confidence === 'medium') && expenditure.kcal > 0);
  const burn = real ? expenditure.kcal
    : restingEnergy({ sex: a.sex, age: ageOf(a.dob, now), weightKg: a.weightKg, heightCm: a.heightCm }).bmr * factorOf(a);
  const ten = n => Math.round(n / 10) * 10;
  if (a.health.includes('pregnant')) return { targets: null, burn: null, real: false, held: 'pregnant' };
  const thin = bmi(a.weightKg, a.heightCm) < THIN_BMI;
  let by = change(a.goal, burn);
  const held = by < 0 ? (a.health.length ? 'health' : thin ? 'thin' : paused ? 'paused' : null) : null;
  if (held) by = 0;
  let kcal = burn + by;
  if (by < 0) {
    kcal = Math.max(kcal, burn - (a.weightKg * MAX_LOSS_PCT_PER_WEEK / 100 * KCAL_PER_KG_FAT) / 7);
    // A small person's burn can sit under the floor, and eating what you burn is not a diet.
    kcal = Math.max(kcal, Math.min(burn, FLOOR_KCAL[a.sex]));
  }
  kcal = ten(kcal);
  const m = splitKcal(kcal, a.weightKg);
  return { targets: { kcal, p: m.protein, c: m.carbs, f: m.fat }, burn: ten(burn), real, held };
}

/**
 * Keeps the answers and sets the goal and the targets they lead to. `keepTargets`: a trainer's plan gives
 * the numbers, so they stay. The water target someone chose is never touched.
 */
export function saveSetup(doc, a, r, { keepTargets = false, now = Date.now() } = {}) {
  const at = new Date(now).toISOString();
  doc.setup = { v: SETUP_VERSION, at: (doc.setup && doc.setup.at) || at, updatedAt: at, answers: a };
  delete doc.setupSkipped;
  doc.goal = COACH_GOAL[a.goal];
  if (!keepTargets) doc.targets = r.targets ? { ...r.targets, water: (doc.targets && doc.targets.water) || DEFAULT_WATER_ML } : null;
  return { ok: true, targets: doc.targets || null };
}

export function skipSetup(doc, now = Date.now()) {
  if (!doc.setup) doc.setupSkipped = new Date(now).toISOString();
  return { ok: true };
}

export const answersOf = doc => (doc && doc.setup && record(doc.setup.answers) ? doc.setup.answers : null);
/** For the first screen: 'done', 'skipped', or 'new' for someone to ask. */
export const setupState = doc => (answersOf(doc) ? 'done' : doc && doc.setupSkipped ? 'skipped' : 'new');

/** Whether Coach holds cuts for now: a crisis or a medical flag (a week), or food worries (four weeks). */
export const cutsPaused = (doc, today) => {
  const c = doc && record(doc.coach) ? doc.coach : {};
  return (typeof c.holdUntil === 'string' && c.holdUntil > today) || (typeof c.noCutUntil === 'string' && c.noCutUntil >= today);
};

/** What the answers rule out for Coach, whatever a week's numbers say: 'none' (no change at all), 'no-cut' or null. */
export function coachLimit(doc, weightKg = null) {
  const a = answersOf(doc);
  if (!a) return null;
  const health = Array.isArray(a.health) ? a.health : [];
  if (health.includes('pregnant')) return 'none';
  return health.length || (a.heightCm > 0 && bmi(weightKg || a.weightKg, a.heightCm) < THIN_BMI) ? 'no-cut' : null;
}
