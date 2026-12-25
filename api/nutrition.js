// Nutrition plans (docs/dev/trainers-nutrition.md). A trainer writes a plan for one of their
// trainees: daily targets worked out HERE from a few inputs, and meals typed by the trainer. The
// trainee ticks meals as eaten. No AI is involved and nothing is read from the intake form.
//
// The numbers are never taken from the request. The server recomputes the targets from `inputs`
// every time a plan is saved, and refuses a target below the safety floor or a loss that is too
// fast. The two formulas are a hand copy of frontend/src/lib/body-calc.js (the api image cannot
// import the frontend); api/test/nutrition.test.js compares the two so they cannot drift.
// Kept as a small module with no imports beyond node:crypto so it can be unit-tested without
// booting the server.
import crypto from 'node:crypto';

export const MAX_MEALS = 8;
export const MAX_ITEMS = 12;
export const KEEP_DAYS = 90;             // how long the ticks are kept
export const TICK_WINDOW_DAYS = 7;       // how far back a trainee may still tick a day
export const FLOOR_KCAL = { female: 1200, male: 1500 };
export const MAX_LOSS_PCT_PER_WEEK = 1;  // percent of body weight
const KCAL_PER_KG_FAT = 7700;

// The activity factors of body-calc.js ACTIVITY_LEVELS.
const ACTIVITY = { none: 1.2, light: 1.375, moderate: 1.55, high: 1.725, extreme: 1.9 };
const GOALS = ['lose', 'maintain', 'gain'];
// The daily kcal each goal moves from maintenance, with the range a trainer may pick from.
const ADJUST = { lose: { def: -400, min: -500, max: -300 }, maintain: { def: 0, min: 0, max: 0 }, gain: { def: 300, min: 250, max: 500 } };

const str = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);
const record = x => !!x && typeof x === 'object' && !Array.isArray(x);
const round = (n, to = 1) => Math.round(n / to) * to;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const isoOf = ms => new Date(ms).toISOString().slice(0, 10);

/** The same figures as body-calc.js bmrResult. */
export function restingEnergy({ sex, age, weightKg, heightCm, fatPct }) {
  if (Number.isFinite(fatPct) && fatPct > 0 && fatPct < 100) return { bmr: 370 + 21.6 * weightKg * (1 - fatPct / 100), formula: 'katch-mcardle' };
  return { bmr: 10 * weightKg + 6.25 * heightCm - 5 * age + (sex === 'female' ? -161 : 5), formula: 'mifflin-st-jeor' };
}

/** `inputs` as plain checked numbers and names, or { error, code }. */
export function cleanInputs(raw) {
  if (!record(raw)) return { error: 'inputs required', code: 'inputs' };
  const sex = raw.sex === 'female' || raw.sex === 'male' ? raw.sex : null;
  if (!sex) return { error: 'sex must be male or female', code: 'sex' };
  const age = num(raw.age), heightCm = num(raw.heightCm), weightKg = num(raw.weightKg);
  if (!(age >= 18 && age <= 100)) return { error: 'age must be 18 to 100', code: 'age' };
  if (!(heightCm >= 120 && heightCm <= 230)) return { error: 'height must be 120 to 230 cm', code: 'height' };
  if (!(weightKg >= 35 && weightKg <= 250)) return { error: 'weight must be 35 to 250 kg', code: 'weight' };
  const activity = typeof raw.activity === 'string' && ACTIVITY[raw.activity] ? raw.activity : null;
  if (!activity) return { error: 'activity must be none, light, moderate, high or extreme', code: 'activity' };
  const goal = GOALS.includes(raw.goal) ? raw.goal : null;
  if (!goal) return { error: 'goal must be lose, maintain or gain', code: 'goal' };
  const out = { sex, age: Math.round(age), heightCm: round(heightCm, 0.1), weightKg: round(weightKg, 0.1), activity, goal };
  if (raw.bodyFat != null && raw.bodyFat !== '') {
    const f = num(raw.bodyFat);
    if (!(f >= 3 && f <= 60)) return { error: 'body fat must be 3 to 60 percent', code: 'body-fat' };
    out.bodyFat = round(f, 0.1);
  }
  if (raw.adjust != null && raw.adjust !== '') {
    const a = num(raw.adjust), r = ADJUST[goal];
    if (!Number.isInteger(a) || a < r.min || a > r.max) return { error: `adjust must be ${r.min} to ${r.max} for this goal`, code: 'adjust' };
    out.adjust = a;
  }
  return out;
}

/** Protein about 1.8 g a kg (never more than a third of the calories), fat about 1 g a kg (0.8 when that
 *  would leave under 50 g of carbs), carbs the rest. */
export function splitKcal(kcal, weightKg) {
  const protein = Math.round(Math.min(1.8 * weightKg, (kcal * 0.35) / 4));
  let fat = Math.round(1.0 * weightKg);
  let carbs = Math.round((kcal - protein * 4 - fat * 9) / 4);
  if (carbs < 50) { fat = Math.round(0.8 * weightKg); carbs = Math.max(0, Math.round((kcal - protein * 4 - fat * 9) / 4)); }
  return { protein, carbs, fat };
}

/**
 * Daily targets from the inputs, or { error, code }: the calories, protein, carbs and fat, and the
 * resting energy and daily total they came from. A deficit that lands under the floor, or a loss
 * faster than 1% of body weight a week, is refused rather than quietly raised: the trainer must see it.
 */
export function targetsFor(raw) {
  const i = cleanInputs(raw);
  if (i.error) return i;
  const { bmr, formula } = restingEnergy({ sex: i.sex, age: i.age, weightKg: i.weightKg, heightCm: i.heightCm, fatPct: i.bodyFat });
  const tdee = bmr * ACTIVITY[i.activity];
  const adjust = i.adjust != null ? i.adjust : ADJUST[i.goal].def;
  const kcal = round(tdee + adjust, 10);
  const floor = FLOOR_KCAL[i.sex];
  // The floor guards a deficit. A small person's maintenance can sit under it and that is not a diet.
  if (adjust < 0 && kcal < floor) return { error: `${kcal} kcal is under the safe minimum of ${floor} kcal a day`, code: 'kcal-floor' };
  const lossKgWeek = adjust < 0 ? (-adjust * 7) / KCAL_PER_KG_FAT : 0;
  if (lossKgWeek > (i.weightKg * MAX_LOSS_PCT_PER_WEEK) / 100) return { error: 'that loses more than 1% of body weight a week', code: 'loss-rate' };
  return { inputs: i, targets: { kcal, ...splitKcal(kcal, i.weightKg) }, basis: { bmr: Math.round(bmr), tdee: Math.round(tdee), adjust, formula } };
}

const mealOf = m => {
  if (!record(m)) return null;
  const name = str(m.name, 40);
  if (!name) return null;
  const items = (Array.isArray(m.items) ? m.items : []).map(x => str(x, 120)).filter(Boolean).slice(0, MAX_ITEMS);
  if (!items.length) return null;
  const meal = { id: typeof m.id === 'string' && /^[A-Za-z0-9_-]{1,24}$/.test(m.id) ? m.id : crypto.randomBytes(4).toString('base64url'), name, items };
  if (typeof m.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(m.time)) meal.time = m.time;
  const k = num(m.kcal), p = num(m.protein);
  if (k >= 0 && k <= 3000) meal.kcal = Math.round(k);
  if (p >= 0 && p <= 300) meal.protein = Math.round(p);
  return meal;
};

/** The plan a trainer may store: allow-listed fields, size limits, targets recomputed. { error, code } otherwise. */
export function cleanPlan(input) {
  if (!record(input)) return { error: 'plan required', code: 'plan' };
  const t = targetsFor(input.inputs);
  if (t.error) return t;
  const rawMeals = Array.isArray(input.meals) ? input.meals : [];
  if (!rawMeals.length) return { error: 'add at least one meal', code: 'meals' };
  if (rawMeals.length > MAX_MEALS) return { error: `at most ${MAX_MEALS} meals`, code: 'meals' };
  const meals = rawMeals.map(mealOf);
  if (meals.some(m => !m)) return { error: 'every meal needs a name and at least one item', code: 'meals' };
  if (new Set(meals.map(m => m.id)).size !== meals.length) return { error: 'meal ids must be different', code: 'meals' };
  return { inputs: t.inputs, targets: t.targets, basis: t.basis, note: str(input.note, 600), meals };
}

/** Give `uid` this plan, replacing the one they have. Returns the stored plan or { error, code }. */
export function setNutrition(db, uid, by, input, now = Date.now()) {
  const clean = cleanPlan(input);
  if (clean.error) return clean;
  db.nutrition = db.nutrition || {};
  const old = db.nutrition[uid];
  const stamp = new Date(now).toISOString();
  const plan = { ...clean, v: (old ? old.v : 0) + 1, by: str(by, 40), createdAt: old ? old.createdAt : stamp, updatedAt: stamp };
  db.nutrition[uid] = plan;
  return plan;
}

export const getNutrition = (db, uid) => (db.nutrition && db.nutrition[uid]) || null;

/** Take the plan back. True when there was one. The ticks stay: they are the trainee's own record. */
export function removeNutrition(db, uid) {
  if (!db.nutrition || !db.nutrition[uid]) return false;
  delete db.nutrition[uid];
  if (!Object.keys(db.nutrition).length) delete db.nutrition;
  return true;
}

/** The meals ticked on each day of the last `days`, for one person: { 'YYYY-MM-DD': [mealId] }. */
export function ticksFor(db, uid, now = Date.now(), days = TICK_WINDOW_DAYS) {
  const log = (db.nutritionLog && db.nutritionLog[uid]) || {};
  const from = isoOf(now - (days - 1) * 86400000);
  const out = {};
  for (const [d, ids] of Object.entries(log)) if (d >= from && Array.isArray(ids)) out[d] = [...ids];
  return out;
}

export const MEAL_STATUSES = ['ate', 'swap', 'skip'];

/** Meals marked swapped or skipped in the last `days`: { 'YYYY-MM-DD': { mealId: 'swap'|'skip' } }. */
export function statusesFor(db, uid, now = Date.now(), days = TICK_WINDOW_DAYS) {
  const st = (db.nutritionStatus && db.nutritionStatus[uid]) || {};
  const from = isoOf(now - (days - 1) * 86400000);
  const out = {};
  for (const [d, m] of Object.entries(st)) if (d >= from && m && typeof m === 'object') out[d] = { ...m };
  return out;
}

/**
 * Tick or untick one meal for one day. Own record only (the caller passes the session's uid), a
 * day in the last TICK_WINDOW_DAYS and not (much) in the future, and a meal the plan really has.
 */
export function tickMeal(db, uid, input, now = Date.now()) {
  const { date, mealId } = input || {};
  let eaten = input ? input.eaten : undefined;
  const plan = getNutrition(db, uid);
  if (!plan) return { error: 'no nutrition plan', code: 'no-plan' };
  if (typeof date !== 'string' || !ISO_DAY.test(date) || Number.isNaN(Date.parse(date + 'T00:00:00Z'))) return { error: 'date must be YYYY-MM-DD', code: 'date' };
  // The server's day is UTC and a phone's is not: someone east of Greenwich is already on tomorrow's
  // date for part of the night, so one day ahead is let through. Two days ahead never is a real day.
  const latest = isoOf(now + 86400000), oldest = isoOf(now - (TICK_WINDOW_DAYS - 1) * 86400000);
  if (date > latest || date < oldest) return { error: 'that day cannot be changed', code: 'date' };
  if (typeof mealId !== 'string' || !plan.meals.some(m => m.id === mealId)) return { error: 'no such meal', code: 'meal' };
  // `status` is the newer way: 'ate' (as planned), 'swap' (ate something else), 'skip', or null to
  // clear. `eaten` true/false still works and means 'ate' / null.
  let status;
  if (eaten === undefined && input && 'status' in input) {
    status = input.status;
    if (status !== null && !MEAL_STATUSES.includes(status)) return { error: 'status must be ate, swap or skip', code: 'status' };
    eaten = status === 'ate';
  } else if (typeof eaten !== 'boolean') return { error: 'eaten must be true or false', code: 'eaten' };
  else status = eaten ? 'ate' : null;
  db.nutritionStatus = db.nutritionStatus || {};
  const st = db.nutritionStatus[uid] = db.nutritionStatus[uid] || {};
  const dayStatus = { ...(st[date] || {}) };
  if (status === 'swap' || status === 'skip') dayStatus[mealId] = status; else delete dayStatus[mealId];
  if (Object.keys(dayStatus).length) st[date] = dayStatus; else delete st[date];
  db.nutritionLog = db.nutritionLog || {};
  const log = db.nutritionLog[uid] = db.nutritionLog[uid] || {};
  const set = new Set(Array.isArray(log[date]) ? log[date] : []);
  if (eaten) set.add(mealId); else set.delete(mealId);
  if (set.size) log[date] = [...set]; else delete log[date];
  const keepFrom = isoOf(now - KEEP_DAYS * 86400000);
  for (const d of Object.keys(log)) if (d < keepFrom) delete log[d];
  for (const d of Object.keys(st)) if (d < keepFrom) delete st[d];
  if (!Object.keys(log).length) delete db.nutritionLog[uid];
  if (!Object.keys(db.nutritionLog).length) delete db.nutritionLog;
  if (!Object.keys(st).length) delete db.nutritionStatus[uid];
  if (!Object.keys(db.nutritionStatus).length) delete db.nutritionStatus;
  return { ok: true, ticks: ticksFor(db, uid, now), statuses: statusesFor(db, uid, now) };
}

/**
 * How much of the plan was followed over the last `days`: ticked meals over planned meals, from the
 * day the plan was last updated on (days before it say nothing about this plan).
 */
export function adherence(db, uid, now = Date.now(), days = 14) {
  const plan = getNutrition(db, uid);
  if (!plan) return null;
  const log = (db.nutritionLog && db.nutritionLog[uid]) || {};
  const start = plan.updatedAt.slice(0, 10);
  const st = (db.nutritionStatus && db.nutritionStatus[uid]) || {};
  let planned = 0, eaten = 0, swapped = 0, skipped = 0;
  for (let k = 0; k < days; k++) {
    const d = isoOf(now - k * 86400000);
    if (d < start) break;
    planned += plan.meals.length;
    eaten += (Array.isArray(log[d]) ? log[d] : []).filter(id => plan.meals.some(m => m.id === id)).length;
    for (const [id, v] of Object.entries(st[d] || {})) {
      if (!plan.meals.some(m => m.id === id)) continue;
      if (v === 'swap') swapped++; else if (v === 'skip') skipped++;
    }
  }
  return { planned, eaten, swapped, skipped, percent: planned ? Math.round((eaten / planned) * 100) : null, days };
}

/** Drop everything held for a profile that is being deleted: the plan they have and their ticks. */
export function dropNutrition(db, uid) {
  if (db.nutrition) { delete db.nutrition[uid]; if (!Object.keys(db.nutrition).length) delete db.nutrition; }
  if (db.nutritionLog) { delete db.nutritionLog[uid]; if (!Object.keys(db.nutritionLog).length) delete db.nutritionLog; }
  if (db.nutritionStatus) { delete db.nutritionStatus[uid]; if (!Object.keys(db.nutritionStatus).length) delete db.nutritionStatus; }
}
