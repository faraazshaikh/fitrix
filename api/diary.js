// A person's food diary, water, habits and weekly check-ins: one JSON file per person under
// DATA_DIR/diary/<uid>.json. The functions on the document are pure and tested on their own
// (test/diary.test.js); loadDiary and saveDiary are the only ones that touch the disk.
//
// Calories and macros are worked out here from the food and the grams (foods.js), never taken
// from the phone, except for a Quick add, which is the person typing a number on purpose.
import path from 'node:path';
import crypto from 'node:crypto';
import { loadJson, saveJson, removeJson } from './durable.js';
import { gramsFor, macrosFor, UNITS } from './foods.js';

export const SLOTS = ['breakfast', 'lunch', 'snacks', 'dinner'];
export const KEEP_DAYS = 400;
export const MAX_FOOD_PER_DAY = 80;
export const MAX_HABITS = 8;
export const WATER_MAX_ML = 8000;
export const RECENT_MAX = 40;
export const DEFAULT_WATER_ML = 2500;

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const isoOf = ms => new Date(ms).toISOString().slice(0, 10);
const text = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const newId = () => crypto.randomBytes(6).toString('base64url');
const n1 = v => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 10) / 10);

export const emptyDiary = () => ({ v: 1, targets: null, habits: [], days: {}, checkins: {}, recent: [], health: {} });

const fileOf = (dataDir, uid) => path.join(dataDir, 'diary', String(uid).replace(/[^a-zA-Z0-9_-]/g, '') + '.json');

/** Empty when there is none yet. A damaged one comes from its copy, or throws (durable.js loadJson). */
export function loadDiary(dataDir, uid) {
  return { ...emptyDiary(), ...loadJson(fileOf(dataDir, uid)) };
}

export function saveDiary(dataDir, uid, doc) {
  saveJson(fileOf(dataDir, uid), doc);
}

export function deleteDiary(dataDir, uid) {
  return removeJson(fileOf(dataDir, uid));
}

/**
 * A day the diary may change: a real date, not more than a day ahead (a phone east of the
 * server's UTC is already on tomorrow) and not older than KEEP_DAYS.
 */
export function okDay(date, now = Date.now()) {
  if (typeof date !== 'string' || !ISO_DAY.test(date)) return false;
  const ms = Date.parse(date + 'T00:00:00Z');
  if (Number.isNaN(ms) || isoOf(ms) !== date) return false; // 2026-02-30 is not a day
  return date <= isoOf(now + 86400000) && date >= isoOf(now - KEEP_DAYS * 86400000);
}

function dayOf(doc, date) {
  doc.days = doc.days || {};
  return (doc.days[date] = doc.days[date] || {});
}

function tidy(doc, date) {
  const d = doc.days && doc.days[date];
  if (!d) return;
  if (Array.isArray(d.food) && !d.food.length) delete d.food;
  if (d.habits && !Object.keys(d.habits).length) delete d.habits;
  if (!d.water) delete d.water;
  if (!Object.keys(d).length) delete doc.days[date];
}

/** Drop days older than KEEP_DAYS and check-ins older than a year and a bit. */
export function prune(doc, now = Date.now()) {
  const from = isoOf(now - KEEP_DAYS * 86400000);
  for (const d of Object.keys(doc.days || {})) if (d < from) delete doc.days[d];
  for (const w of Object.keys(doc.checkins || {})) if (w < from) delete doc.checkins[w];
  for (const w of Object.keys(doc.health || {})) if (w < from) delete doc.health[w];
  return doc;
}

/** Targets someone set for themselves. Water in ml; the rest per day. */
export function cleanTargets(raw) {
  if (!raw || typeof raw !== 'object') return { error: 'targets missing', code: 'targets' };
  const kcal = Math.round(Number(raw.kcal));
  if (!Number.isFinite(kcal) || kcal < 800 || kcal > 6000) return { error: 'calories must be 800 to 6000', code: 'kcal' };
  const out = { kcal };
  for (const k of ['p', 'c', 'f']) {
    if (raw[k] == null || raw[k] === '') continue;
    const v = Math.round(Number(raw[k]));
    if (!Number.isFinite(v) || v < 0 || v > 600) return { error: k + ' must be 0 to 600 g', code: k };
    out[k] = v;
  }
  const water = raw.water == null || raw.water === '' ? DEFAULT_WATER_ML : Math.round(Number(raw.water));
  if (!Number.isFinite(water) || water < 500 || water > WATER_MAX_ML) return { error: 'water must be 500 to 8000 ml', code: 'water' };
  out.water = water;
  return { targets: out };
}

export function setTargets(doc, raw) {
  const r = cleanTargets(raw);
  if (r.error) return r;
  doc.targets = r.targets;
  return { ok: true, targets: doc.targets };
}

/**
 * One food as it is kept: { entry }, or { error, code }. `food` is what lookup found ({ id, name, src, per100,
 * serving }), or null for a Quick add, where `input.kcal` (and optionally p, c, f) is taken as typed.
 */
export function makeEntry(input, food, now = Date.now()) {
  if (!food) {
    const name = text(input.name, 80) || 'Quick add';
    const kcal = Math.round(Number(input.kcal));
    if (!Number.isFinite(kcal) || kcal < 0 || kcal > 5000) return { error: 'calories must be 0 to 5000', code: 'kcal' };
    const m = {};
    for (const k of ['p', 'c', 'f']) {
      const v = n1(input[k]);
      if (v != null && (v < 0 || v > 500)) return { error: k + ' must be 0 to 500 g', code: k };
      m[k] = v;
    }
    return { entry: { id: newId(), slot: input.slot, name, src: 'quick', kcal, p: m.p, c: m.c, f: m.f, t: now } };
  }
  const unit = input.unit === 'serving' || Object.prototype.hasOwnProperty.call(UNITS, input.unit) ? input.unit : null;
  if (!unit) return { error: 'unknown portion', code: 'unit' };
  const g = gramsFor(food, input.qty, unit);
  if (g == null) return { error: 'that amount does not work for this food', code: 'qty' };
  const entry = { id: newId(), slot: input.slot, name: food.name, ref: food.id, src: food.src, qty: Number(input.qty), unit, g, ...macrosFor(food, g), t: now };
  if (unit === 'serving' && food.serving) entry.unitName = food.serving.unit;
  return { entry };
}

const dayFor = (doc, input, now) => {
  if (!okDay(input && input.date, now)) return { error: 'that day cannot be changed', code: 'date' };
  if (!SLOTS.includes(input.slot)) return { error: 'meal must be breakfast, lunch, snacks or dinner', code: 'slot' };
  const day = dayOf(doc, input.date);
  day.food = Array.isArray(day.food) ? day.food : [];
  return { day };
};

/** Log a food on a day. */
export function addFood(doc, input, food, now = Date.now()) {
  const d = dayFor(doc, input, now);
  if (d.error) return d;
  if (d.day.food.length >= MAX_FOOD_PER_DAY) return { error: 'that day is full', code: 'full' };
  const r = makeEntry(input, food, now);
  if (r.error) return r;
  const entry = r.entry;
  if (food) remember(doc, { ref: food.id, name: food.name, qty: entry.qty, unit: entry.unit, unitName: entry.unitName || null });
  d.day.food.push(entry);
  return { ok: true, entry };
}

/** Log several at once: a meal of someone's own diet (diet.js mealEntries). All of it or none. */
export function addMeal(doc, input, items, now = Date.now()) {
  const d = dayFor(doc, input, now);
  if (d.error) return d;
  if (!items.length) return { error: 'that meal is not in your diet', code: 'missing' };
  if (d.day.food.length + items.length > MAX_FOOD_PER_DAY) return { error: 'that day is full', code: 'full' };
  d.day.food.push(...items.map(i => ({ ...i, id: newId(), slot: input.slot, t: now })));
  return { ok: true, added: items.length };
}

/** Log several foods of the list at once: `items` { qty, unit } beside `foods`, as lookup found them. All or none. */
export function addFoods(doc, input, items, foods, now = Date.now()) {
  const d = dayFor(doc, input, now);
  if (d.error) return d;
  if (d.day.food.length + items.length > MAX_FOOD_PER_DAY) return { error: 'that day is full', code: 'full' };
  const made = items.map((i, k) => makeEntry({ slot: input.slot, qty: i.qty, unit: i.unit }, foods[k], now));
  const bad = made.find(m => m.error);
  if (bad) return bad;
  made.forEach(({ entry }, k) => remember(doc, { ref: foods[k].id, name: foods[k].name, qty: entry.qty, unit: entry.unit, unitName: entry.unitName || null }));
  d.day.food.push(...made.map(m => m.entry));
  return { ok: true, added: made.length, ids: made.map(m => m.entry.id) };
}

function remember(doc, r) {
  doc.recent = (Array.isArray(doc.recent) ? doc.recent : []).filter(x => x && x.ref !== r.ref);
  doc.recent.unshift(r);
  doc.recent.length = Math.min(doc.recent.length, RECENT_MAX);
}

export function removeFood(doc, date, id) {
  const day = doc.days && doc.days[date];
  if (!day || !Array.isArray(day.food)) return { error: 'not found', code: 'missing' };
  const i = day.food.findIndex(e => e.id === id);
  if (i < 0) return { error: 'not found', code: 'missing' };
  day.food.splice(i, 1);
  tidy(doc, date);
  return { ok: true };
}

/** Add (or with a negative number, take back) water for a day, clamped to 0…WATER_MAX_ML. */
/**
 * Runs `change` once per `cid`, the id the phone gave this log (frontend lib/food-queue.js). One that
 * arrived but whose answer was lost comes again with the same id, and is answered without a change.
 */
const CID = /^[\w-]{8,40}$/, CIDS_KEPT = 300;
export function once(doc, cid, change) {
  if (typeof cid !== 'string' || !CID.test(cid)) return change(doc);
  const seen = Array.isArray(doc.sent) ? doc.sent : [];
  if (seen.includes(cid)) return { ok: true, again: true };
  const r = change(doc);
  if (r && !r.error) doc.sent = [...seen, cid].slice(-CIDS_KEPT);
  return r;
}

export function addWater(doc, date, ml, now = Date.now()) {
  if (!okDay(date, now)) return { error: 'that day cannot be changed', code: 'date' };
  const d = Math.round(Number(ml));
  if (!Number.isFinite(d) || d === 0 || Math.abs(d) > 2000) return { error: 'water must be up to 2000 ml at a time', code: 'water' };
  const day = dayOf(doc, date);
  day.water = Math.max(0, Math.min(WATER_MAX_ML, (Number(day.water) || 0) + d));
  const water = day.water;
  tidy(doc, date);
  return { ok: true, water };
}

/**
 * Replace the habit list. Habits keep their ids by position of the same name, so ticks on past days
 * still count; a removed habit's past ticks stay but no longer count.
 */
export function setHabits(doc, list) {
  if (!Array.isArray(list)) return { error: 'habits must be a list', code: 'habits' };
  const names = list.map(h => text(typeof h === 'string' ? h : h && h.name, 40)).filter(Boolean);
  if (names.length > MAX_HABITS) return { error: 'up to ' + MAX_HABITS + ' habits', code: 'habits' };
  if (new Set(names.map(n => n.toLowerCase())).size !== names.length) return { error: 'two habits have the same name', code: 'habits' };
  const old = new Map((doc.habits || []).map(h => [h.name.toLowerCase(), h.id]));
  doc.habits = names.map(name => ({ id: old.get(name.toLowerCase()) || newId(), name }));
  return { ok: true, habits: doc.habits };
}

export function markHabit(doc, date, id, done, now = Date.now()) {
  if (!okDay(date, now)) return { error: 'that day cannot be changed', code: 'date' };
  if (!(doc.habits || []).some(h => h.id === id)) return { error: 'no such habit', code: 'habit' };
  if (typeof done !== 'boolean') return { error: 'done must be true or false', code: 'done' };
  const day = dayOf(doc, date);
  day.habits = day.habits || {};
  if (done) day.habits[id] = true; else delete day.habits[id];
  const habits = { ...day.habits };
  tidy(doc, date);
  return { ok: true, habits };
}

const scale = v => { const n = Math.round(Number(v)); return n >= 1 && n <= 5 ? n : null; };

/** The weekly check-in, keyed by the week's Monday. */
export function saveCheckin(doc, monday, raw, now = Date.now()) {
  if (!okDay(monday, now + 7 * 86400000) || new Date(monday + 'T00:00:00Z').getUTCDay() !== 1) return { error: 'week must start on a Monday', code: 'week' };
  const c = { energy: scale(raw && raw.energy), sleep: scale(raw && raw.sleep), hunger: scale(raw && raw.hunger), note: text(raw && raw.note, 600), t: now };
  if (c.energy == null && c.sleep == null && c.hunger == null && !c.note) return { error: 'nothing to save', code: 'empty' };
  doc.checkins = doc.checkins || {};
  doc.checkins[monday] = c;
  return { ok: true, checkin: c };
}

// Weekly averages of what the phone reads from Health Connect (Mi Fitness and others), sent by the
// owner's own phone when they switch on "Keep weekly averages on my Fitrix server". Only averages,
// never the day-by-day or minute-by-minute readings. Private: the partner and trainer views do not
// get them (they read week-core.js weekSummary, which does not include them).
export const HEALTH_WEEKS_MAX = 60;
const HEALTH_RANGE = {
  steps: [0, 200000],   // average steps a day
  sleep: [0, 1200],     // average minutes asleep a night
  rhr: [25, 250],       // average resting heart rate, bpm
  cal: [0, 20000],      // average active kcal a day
  dist: [0, 200000],    // average metres a day
  spo2: [70, 100],      // average blood oxygen, percent
  ex: [0, 10080],       // the week's total minutes of workouts other apps recorded
};
function healthWeek(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const out = { days: {} };
  for (const [k, [lo, hi]] of Object.entries(HEALTH_RANGE)) {
    const v = Number(raw[k]);
    const n = Math.round(Number(raw.days && raw.days[k]));
    if (Number.isFinite(v) && v >= lo && v <= hi && n >= 1 && n <= 7) { out[k] = Math.round(v); out.days[k] = n; }
  }
  if (raw.rhrEst === true && out.rhr != null) out.rhrEst = true;
  // How many of those workouts: rides on the same days as the minutes.
  const n = Math.round(Number(raw.exN));
  if (out.ex != null && Number.isFinite(n) && n >= 1 && n <= 50) out.exN = n;
  return Object.keys(out.days).length ? out : null;
}

/** Saves weekly health averages keyed by each week's Monday; a week sent again replaces the kept one. */
export function saveHealthWeeks(doc, weeks, now = Date.now()) {
  if (!weeks || typeof weeks !== 'object' || Array.isArray(weeks)) return { error: 'weeks must be an object', code: 'weeks' };
  const keys = Object.keys(weeks);
  if (!keys.length) return { error: 'nothing to save', code: 'empty' };
  if (keys.length > HEALTH_WEEKS_MAX) return { error: 'too many weeks', code: 'weeks' };
  const from = isoOf(now - KEEP_DAYS * 86400000);
  const clean = {};
  for (const m of keys) {
    if (!okDay(m, now + 7 * 86400000) || new Date(m + 'T00:00:00Z').getUTCDay() !== 1 || m < from) return { error: 'each week must start on a Monday', code: 'week' };
    const w = healthWeek(weeks[m]);
    if (w) clean[m] = { ...w, t: now };
  }
  doc.health = doc.health || {};
  Object.assign(doc.health, clean);
  return { ok: true, saved: Object.keys(clean).length };
}

/** The person's own goal for the coach: lose, recomp, gain or maintain (null clears it). */
export const DIARY_GOALS = ['lose', 'recomp', 'gain', 'maintain'];
export function setGoal(doc, goal) {
  if (goal === null) { delete doc.goal; return { ok: true, goal: null }; }
  if (!DIARY_GOALS.includes(goal)) return { error: 'goal must be lose, recomp, gain or maintain', code: 'goal' };
  doc.goal = goal;
  return { ok: true, goal };
}

/** Removes every kept health week: the switch turned off. */
export function clearHealthWeeks(doc) {
  doc.health = {};
  return { ok: true };
}

/** One day as the Food screen shows it. */
export function dayView(doc, date) {
  const day = (doc.days && doc.days[date]) || {};
  const food = Array.isArray(day.food) ? day.food : [];
  const sum = k => Math.round(food.reduce((t, e) => t + (Number(e[k]) || 0), 0) * 10) / 10;
  return {
    date, food,
    totals: { kcal: Math.round(sum('kcal')), p: sum('p'), c: sum('c'), f: sum('f') },
    water: Number(day.water) || 0,
    habits: day.habits || {},
  };
}
