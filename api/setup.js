// The first setup (Dec 2026): a person says what they want, a few facts about themselves, and what to
// keep in mind (injuries, allergies, food, health), and the server works out their daily targets. Kept in
// their own diary file as `setup`, so it is backed up, reset and deleted with the diary, and neither a
// partner nor a trainer is ever handed it. Pure functions over that document (test/setup.test.js).
//
// The numbers are worked out here, never taken from the phone and never by an AI. What no answer can talk
// round: under 18 is refused; nobody whose BMI is under 18.5 gets a calorie cut; someone pregnant or
// breastfeeding, or who has or had an eating disorder, gets no calorie target at all; with kidney disease
// there is no protein target (Fitrix gives about 1.8 g per kg, kidney guidance is around 0.8); and a cut
// stays above nutrition.js FLOOR_KCAL and under its weekly loss. Any other health answer means no cut
// either, until the person says their doctor is fine with it.
import { FLOOR_KCAL, MAX_LOSS_PCT_PER_WEEK, restingEnergy, splitKcal } from './nutrition.js';
import { DEFAULT_WATER_ML } from './diary.js';

export const SETUP_VERSION = 1;
export const GOALS = ['lose', 'fat', 'gain', 'recomp', 'strength', 'general', 'endurance'];
export const PLACES = ['full', 'basic', 'home', 'none'];
export const EXPERIENCE = ['new', 'returning', 'regular'];
export const JOBS = ['desk', 'feet', 'heavy'];
export const MINUTES = [30, 45, 60, 90];
export const INJURIES = ['knee', 'shoulder', 'lower-back', 'neck', 'wrist', 'hip', 'other'];
export const ALLERGIES = ['gluten', 'dairy', 'nuts', 'eggs', 'shellfish', 'soy', 'other'];
export const DIETS = ['non-veg', 'halal', 'veg', 'eggs', 'jain', 'other'];
export const HEALTH = ['heart', 'blood-pressure', 'chest-pain', 'diabetes', 'kidney', 'eating', 'pregnant', 'medication', 'doctor-advised-against'];
// What a doctor's "fine" does not change here.
const NEVER_CLEARED = ['eating', 'pregnant', 'doctor-advised-against'];
// The leanest a body fat goal may be, in percent: the low end of what suits someone who is not a
// competing athlete.
export const FAT_FLOOR = { male: 10, female: 18 };
export const THIN_BMI = 18.5;
const KCAL_PER_KG_FAT = 7700;

// Coach knows four goals (coach-brain.js GOALS): the last three hold the weight.
const COACH_GOAL = { lose: 'lose', fat: 'lose', gain: 'gain', recomp: 'recomp', strength: 'maintain', general: 'maintain', endurance: 'maintain' };
// What each goal moves from the burn. Recomposition is a share of it, the one Coach steers to.
const change = (goal, burn) => ({ lose: -400, fat: -400, gain: 300, recomp: -0.05 * burn }[goal] || 0);
// The activity factors of body-calc.js ACTIVITY_LEVELS, from "light" up: days a week, and one step more
// for heavy work.
const FACTORS = [1.375, 1.55, 1.725, 1.9];
const factorOf = a => FACTORS[(a.days <= 3 ? 0 : a.days <= 5 ? 1 : 2) + (a.job === 'heavy' ? 1 : 0)];

/** Several goals at once give one direction for the calories: fat loss with muscle is a recomposition, and
 * strength, fitness and endurance move nothing beside another goal. `goals` is in the order of GOALS. */
export function paceOf(goals) {
  const has = g => goals.includes(g), down = has('lose') || has('fat');
  if (has('recomp') || (down && has('gain'))) return 'recomp';
  return down ? 'lose' : has('gain') ? 'gain' : goals[0];
}
/** The one goal that names the target: a body fat to reach, or else what the calories follow. */
export const mainGoal = goals => (goals.includes('fat') ? 'fat' : paceOf(goals));
/** Answers from before Dec 2026 hold one goal. */
export const goalsOf = a => (Array.isArray(a.goals) && a.goals.length ? a.goals : [a.goal]);

const bmi = (kg, cm) => kg / (cm / 100) ** 2;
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

/** The weight someone would have at a body fat of `goal` percent, keeping all the muscle they have now. */
export const weightAtFat = (kg, now, goal) => Math.round(kg * (100 - now) / (100 - goal) * 10) / 10;
function cleanFat(raw, sex, kg, cm) {
  const f = record(raw) ? raw : {}, one = v => Math.round(v * 10) / 10;
  if (!within(f.now, 4, 60)) return bad('body fat now must be 4 to 60%', 'fat');
  if (!(num(f.goal) >= FAT_FLOOR[sex])) return bad(`the body fat goal must be ${FAT_FLOOR[sex]}% or more`, 'fat');
  if (!(f.goal < f.now)) return bad('the body fat goal must be under what it is now', 'fat');
  if (bmi(weightAtFat(kg, f.now, f.goal), cm) < THIN_BMI) return bad('that goal is under a healthy weight', 'fat');
  return { fat: { now: one(f.now), goal: one(f.goal) } };
}

/** The answers as they are kept, or { error, code }. Closed lists and numbers, plus one short line of dislikes. */
export function cleanSetup(raw, now = Date.now()) {
  if (!record(raw)) return bad('answers missing', 'answers');
  if (!GOALS.includes(raw.goal)) return bad('choose a goal', 'goal');
  const picked = ticks(raw.goals, GOALS);
  if (!picked) return bad('goals must come from the list', 'goal');
  // An app from before several goals sends the one it knows, perhaps beside an older list: the one wins.
  const goals = picked.length && mainGoal(picked) === raw.goal ? picked : [raw.goal];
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
  // Reaching a body fat: where someone is and where they want to be. Asked for with that goal only.
  const fat = raw.goal === 'fat' ? cleanFat(raw.fat, raw.sex, raw.weightKg, raw.heightCm) : {};
  if (fat.error) return fat;
  // "Something else", in the person's own words. On this server only: no AI is handed them.
  const note = (on, v) => (on ? words(v, 200) : '');
  return {
    answers: {
      goal: raw.goal, goals, sex: raw.sex, dob: raw.dob, heightCm: Math.round(raw.heightCm * 10) / 10, weightKg: Math.round(raw.weightKg * 10) / 10,
      days: raw.days, minutes: raw.minutes, place: raw.place, experience: raw.experience, job: raw.job,
      injuries, allergies, diet: raw.diet, meals: raw.meals, dislikes: words(raw.dislikes, 200), health,
      injuryNote: note(injuries.includes('other'), raw.injuryNote), allergyNote: note(allergies.includes('other'), raw.allergyNote), dietNote: note(raw.diet === 'other', raw.dietNote),
      doctorOk: raw.doctorOk === true && health.length > 0 && !health.some(h => NEVER_CLEARED.includes(h)), ...fat,
    },
  };
}

/**
 * The daily targets for cleaned answers: { targets, burn, real, held, noProtein, fat }. `targets` is null for
 * someone pregnant or breastfeeding, or with an eating disorder. `fat` is the way to a body fat goal: the weight
 * there and about how many weeks. `held` says why a goal that cuts does not: 'health', 'thin' or 'paused' (Coach
 * holds cuts after what the person shared, and answering the setup again is no way round it). `expenditure` is what coach-brain.js worked out from weigh-ins and food, used instead of the formula once it is sure.
 */
export function workOut(a, { expenditure = null, paused = false, now = Date.now() } = {}) {
  const real = !!(expenditure && (expenditure.confidence === 'high' || expenditure.confidence === 'medium') && expenditure.kcal > 0);
  const burn = real ? expenditure.kcal
    : restingEnergy({ sex: a.sex, age: ageOf(a.dob, now), weightKg: a.weightKg, heightCm: a.heightCm }).bmr * factorOf(a);
  const ten = n => Math.round(n / 10) * 10;
  for (const h of ['pregnant', 'eating']) if (a.health.includes(h)) return { targets: null, burn: null, real: false, held: h };
  const thin = bmi(a.weightKg, a.heightCm) < THIN_BMI;
  let by = change(paceOf(goalsOf(a)), burn);
  const held = by < 0 ? (a.health.length && !a.doctorOk ? 'health' : thin ? 'thin' : paused ? 'paused' : null) : null;
  if (held) by = 0;
  let kcal = burn + by;
  if (by < 0) {
    kcal = Math.max(kcal, burn - (a.weightKg * MAX_LOSS_PCT_PER_WEEK / 100 * KCAL_PER_KG_FAT) / 7);
    // A small person's burn can sit under the floor, and eating what you burn is not a diet.
    kcal = Math.max(kcal, Math.min(burn, FLOOR_KCAL[a.sex]));
  }
  kcal = ten(kcal);
  const m = splitKcal(kcal, a.weightKg);
  const kidney = a.health.includes('kidney'), toKg = a.fat ? weightAtFat(a.weightKg, a.fat.now, a.fat.goal) : null;
  return {
    targets: kidney ? { kcal } : { kcal, p: m.protein, c: m.carbs, f: m.fat }, burn: ten(burn), real, held, ...(kidney ? { noProtein: true } : {}),
    ...(a.fat ? { fat: { ...a.fat, toKg, weeks: burn - kcal >= 50 ? Math.max(1, Math.round((a.weightKg - toKg) * KCAL_PER_KG_FAT / (burn - kcal) / 7)) : null } } : {}),
  };
}

/**
 * Keeps the answers and sets the goal and the targets they lead to. `keepTargets`: a trainer's plan gives
 * the numbers, so they stay. The water target someone chose is never touched.
 */
export function saveSetup(doc, a, r, { keepTargets = false, now = Date.now() } = {}) {
  const at = new Date(now).toISOString();
  doc.setup = { v: SETUP_VERSION, at: (doc.setup && doc.setup.at) || at, updatedAt: at, answers: a };
  delete doc.setupSkipped;
  doc.goal = COACH_GOAL[paceOf(goalsOf(a))];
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
  const ok = a.doctorOk === true, kg = weightKg || a.weightKg;
  if (health.some(h => NEVER_CLEARED.includes(h) || h === 'kidney' || (h === 'chest-pain' && !ok))) return 'none';
  if (health.length && !ok) return 'no-cut';
  // At the body fat goal, going by the weight it stands for: from here on Coach offers no more cuts.
  if (a.goal === 'fat' && record(a.fat) && kg <= weightAtFat(a.weightKg, a.fat.now, a.fat.goal)) return 'no-cut';
  return a.heightCm > 0 && bmi(kg, a.heightCm) < THIN_BMI ? 'no-cut' : null;
}
