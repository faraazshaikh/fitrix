// Trainee intake and AI-drafted plans (docs/dev/trainers-intake.md, Step 3).
//
// A trainee answers a short intake; their trainer asks for a draft; n8n (outside this server) has an
// AI model write it and posts it back; the trainer reviews, edits and sends it. Everything here is a
// pure function over plain data so it can be unit-tested without booting the server, the way
// trainer.js and assigned-plan.js are.
//
// Three rules the rest of the file rests on:
//   1. What leaves for the AI is an allow-list of structured answers (draftPayload). Free text, names,
//      weight logs and everything else a profile holds never go.
//   2. A draft only exists because the server queued a job for it. The automation key can fulfil that
//      one job, once; it cannot create a draft for anybody else, read anything or send a plan.
//   3. The code, not the AI, has the last word on injuries: a draft that loads a ticked injury area
//      cannot be sent without the trainer saying why.
import { LIB_BY_ID } from './coach/core/library.js';

/* ---------- the closed lists the intake is made of ---------- */

export const GOALS = ['strength', 'muscle', 'general', 'fatloss', 'endurance'];
export const EXPERIENCE = ['new', 'returning', 'regular'];
export const GYMS = ['full', 'basic', 'home', 'none'];
export const JOBS = ['desk', 'feet', 'heavy'];
export const INJURIES = ['knee', 'shoulder', 'lower-back', 'neck', 'wrist', 'hip', 'other'];
export const ALLERGENS = ['gluten', 'dairy', 'nuts', 'eggs', 'shellfish', 'soy', 'other'];
export const SAFETY = ['doctor-advised-against', 'heart', 'chest-pain', 'diabetes', 'blood-pressure', 'pregnant', 'medication'];
export const DIETS = ['veg', 'eggs', 'non-veg', 'halal', 'jain', 'other'];
export const SEXES = ['male', 'female'];
export const MINUTES = [30, 45, 60, 90];

export const MAX_DRAFTS_PER_TRAINEE_DAY = 3;
export const MAX_DRAFTS_PER_TRAINER_DAY = 25;
export const JOB_TIMEOUT_MS = 5 * 60 * 1000;
export const MAX_DRAFT_BYTES = 64 * 1024;
const DAY_MS = 24 * 3600 * 1000;

/** What a gym gives the plan to choose from (catalogue `eq` values). Body weight is never gated. */
export const EQUIPMENT_FOR = {
  full: [],
  basic: ['body weight', 'dumbbell', 'barbell', 'ez barbell', 'cable', 'leverage machine', 'smith machine', 'weighted', 'assisted', 'band', 'resistance band'],
  home: ['body weight', 'dumbbell', 'band', 'resistance band', 'kettlebell', 'stability ball', 'medicine ball', 'suspension trainer'],
  none: ['body weight']
};

const record = x => !!x && typeof x === 'object' && !Array.isArray(x);
const bad = (error, field, code) => ({ error, field, ...(code ? { code } : {}) });
const isDay = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);

// Free text a person typed: control characters out, trimmed, capped. It is shown to the trainer as plain
// text and never sent to the AI (draftPayload does not read it).
// eslint-disable-next-line no-control-regex
const clean = (v, n) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, n) : '');

/** Whole years between a date of birth and `now`, or null for an impossible date. */
export function ageOf(dob, now = Date.now()) {
  if (!isDay(dob)) return null;
  const [y, m, d] = dob.split('-').map(Number);
  const born = new Date(Date.UTC(y, m - 1, d));
  if (born.getUTCFullYear() !== y || born.getUTCMonth() !== m - 1 || born.getUTCDate() !== d) return null;
  const t = new Date(now);
  let age = t.getUTCFullYear() - y;
  if (t.getUTCMonth() < m - 1 || (t.getUTCMonth() === m - 1 && t.getUTCDate() < d)) age--;
  return age;
}

export function ageBand(age) {
  if (!Number.isInteger(age)) return '';
  return age < 25 ? '18-24' : age < 35 ? '25-34' : age < 45 ? '35-44' : age < 55 ? '45-54' : age < 65 ? '55-64' : '65+';
}

/* ---------- validating what a trainee sends ---------- */

function pickList(v, list, max = list.length) {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > max) return null;
  const out = [];
  for (const x of v) {
    if (!list.includes(x)) return null;
    if (!out.includes(x)) out.push(x);
  }
  return out;
}
const inRange = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;

/**
 * The intake as stored, or { error, field }. Only the closed lists and numbers below are kept as
 * `answers` (the part that may go to the AI). Anything typed freely goes to `notes`, which only the
 * trainer reads. An under-18 date of birth is refused outright.
 */
export function cleanIntake(input, now = Date.now()) {
  if (!record(input)) return bad('intake required', 'intake');
  const a = record(input.answers) ? input.answers : input;
  const age = ageOf(a.dob, now);
  if (age === null) return bad('date of birth required', 'dob');
  if (age < 18) return bad('you must be 18 or over to use this', 'dob', 'adult');
  if (age > 100) return bad('check the date of birth', 'dob');
  if (a.sex !== undefined && a.sex !== null && a.sex !== '' && !SEXES.includes(a.sex)) return bad('sex must be male or female, or left out', 'sex');
  if (!inRange(a.heightCm, 100, 250)) return bad('height must be between 100 and 250 cm', 'heightCm');
  if (!inRange(a.weightKg, 25, 400)) return bad('weight must be between 25 and 400 kg', 'weightKg');
  if (!GOALS.includes(a.goal)) return bad('choose a goal', 'goal');
  let target = null;
  if (a.target !== undefined && a.target !== null) {
    if (!record(a.target) || !inRange(a.target.kg, 0.5, 60) || !Number.isInteger(a.target.weeks) || !inRange(a.target.weeks, 1, 104)) return bad('target must be kilograms and weeks', 'target');
    target = { kg: Math.round(a.target.kg * 10) / 10, weeks: a.target.weeks };
  }
  if (!Number.isInteger(a.days) || !inRange(a.days, 1, 6)) return bad('days per week must be 1 to 6', 'days');
  if (!MINUTES.includes(a.minutes)) return bad('session length must be 30, 45, 60 or 90 minutes', 'minutes');
  if (!GYMS.includes(a.gym)) return bad('choose where you train', 'gym');
  if (!EXPERIENCE.includes(a.experience)) return bad('choose your experience', 'experience');
  if (!JOBS.includes(a.job)) return bad('choose how active your job is', 'job');
  const injuries = pickList(a.injuries, INJURIES);
  if (!injuries) return bad('injuries must come from the list', 'injuries');
  const allergies = pickList(a.allergies, ALLERGENS);
  if (!allergies) return bad('allergies must come from the list', 'allergies');
  const safety = pickList(a.safety, SAFETY);
  if (!safety) return bad('the safety answers must come from the list', 'safety');
  if (!DIETS.includes(a.diet)) return bad('choose a diet', 'diet');
  if (!Number.isInteger(a.meals) || !inRange(a.meals, 2, 6)) return bad('meals per day must be 2 to 6', 'meals');
  const c = record(input.consent) ? input.consent : {};
  if (c.trainer !== true) return bad('your trainer needs your agreement to see these answers', 'consent', 'consent-trainer');
  if (c.adult !== true) return bad('confirm you are 18 or over', 'consent', 'consent-adult');
  return {
    answers: {
      dob: a.dob, sex: a.sex || '', heightCm: a.heightCm, weightKg: a.weightKg, goal: a.goal, target,
      days: a.days, minutes: a.minutes, gym: a.gym, experience: a.experience, job: a.job,
      injuries, allergies, safety, diet: a.diet, meals: a.meals
    },
    notes: { safetyDetails: clean(a.safetyDetails ?? input.safetyDetails, 500), dislikes: clean(a.dislikes ?? input.dislikes, 300), anythingElse: clean(a.anythingElse ?? input.anythingElse, 1000) },
    consent: { trainer: true, adult: true, ai: c.ai === true }
  };
}

/* ---------- the intake store (db.intake) ---------- */

/** Save a cleaned intake for `uid`. The version counter goes up on every save; drafts remember theirs. */
export function saveIntake(db, uid, cleaned, now = Date.now()) {
  db.intake = db.intake || {};
  const prev = db.intake[uid];
  const iso = new Date(now).toISOString();
  const ai = cleaned.consent.ai;
  const rec = {
    at: prev ? prev.at : iso, updatedAt: iso, v: (prev ? prev.v : 0) + 1,
    answers: cleaned.answers, notes: cleaned.notes,
    consent: { trainer: true, adult: true, ai, ...(ai ? { aiAt: prev && prev.consent && prev.consent.ai ? prev.consent.aiAt : iso } : {}) }
  };
  db.intake[uid] = rec;
  // Taking AI consent back, by saving without it, deletes what was drafted from the answers.
  if (!ai) dropDraftsForTrainee(db, uid);
  return rec;
}
export const intakeOf = (db, uid) => (db.intake && record(db.intake[uid]) ? db.intake[uid] : null);

/** The trainee's own copy of their intake: everything they typed. */
export const intakeForTrainee = rec => rec && ({ v: rec.v, updatedAt: rec.updatedAt, answers: rec.answers, notes: rec.notes, consent: rec.consent });

/* ---------- flags ---------- */

const FLAG_TEXT = {
  safety: 'The safety screen has a yes or a note. Read it and, if in doubt, ask them to see a doctor first.',
  injury: 'They ticked an injury. Check every exercise in the draft against it.',
  allergy: 'They ticked an allergy or intolerance. It matters for meal plans.',
  'low-bmi': 'Low body mass index with a fat loss goal. Talk to them before sending a deficit plan.',
  aggressive: 'The target is faster than is usually safe or realistic.',
  age: 'Under 21 or over 60. Review the plan with that in mind.',
  'low-days': 'Coming back after a break, aiming to lose fat, on fewer than 3 days. Little to go on.'
};

/** The reasons a trainer has to look closely, from the intake alone. Each needs an acknowledgement before Send. */
export function intakeFlags(rec, now = Date.now()) {
  if (!rec || !record(rec.answers)) return [];
  const a = rec.answers, n = record(rec.notes) ? rec.notes : {};
  const codes = [];
  if ((a.safety && a.safety.length) || n.safetyDetails) codes.push('safety');
  if (a.injuries && a.injuries.length) codes.push('injury');
  if (a.allergies && a.allergies.length) codes.push('allergy');
  const bmi = a.weightKg / ((a.heightCm / 100) ** 2);
  if (a.goal === 'fatloss' && bmi < 18.5) codes.push('low-bmi');
  if (a.target && a.target.weeks > 0) {
    const perWeek = a.target.kg / a.target.weeks;
    if ((a.goal === 'fatloss' && perWeek > 1) || (a.goal !== 'fatloss' && perWeek > 0.75)) codes.push('aggressive');
  }
  const age = ageOf(a.dob, now);
  if (age !== null && (age < 21 || age > 60)) codes.push('age');
  if (a.experience === 'returning' && a.goal === 'fatloss' && a.days < 3) codes.push('low-days');
  return codes.map(code => ({ code, text: FLAG_TEXT[code] }));
}

/* ---------- the split: chosen by the code, from the days a person can train ---------- */

// Muscle groups the plan is held to, and the catalogue body parts that count towards each.
export const MAIN_GROUPS = ['chest', 'back', 'shoulders', 'legs'];
const GROUP_OF = { chest: 'chest', back: 'back', shoulders: 'shoulders', 'upper legs': 'legs', 'lower legs': 'legs', 'upper arms': 'arms', 'lower arms': 'arms', waist: 'core' };
const FULL = { name: 'Full body', groups: ['chest', 'back', 'shoulders', 'legs', 'arms', 'core'] };
const UPPER = { name: 'Upper body', groups: ['chest', 'back', 'shoulders', 'arms'] };
const LOWER = { name: 'Lower body', groups: ['legs', 'core'] };
const PUSH = { name: 'Push', groups: ['chest', 'shoulders', 'arms'] };
const PULL = { name: 'Pull', groups: ['back', 'arms'] };
const LEGS = { name: 'Legs', groups: ['legs', 'core'] };
const SPLITS = {
  1: { name: 'Full body once a week', sessions: [FULL] },
  2: { name: 'Full body twice', sessions: [FULL, FULL] },
  3: { name: 'Full body three times', sessions: [FULL, FULL, FULL] },
  4: { name: 'Upper and lower, twice each', sessions: [UPPER, LOWER, UPPER, LOWER] },
  5: { name: 'Upper, lower, push, pull, legs', sessions: [UPPER, LOWER, PUSH, PULL, LEGS] },
  6: { name: 'Push, pull, legs, twice', sessions: [PUSH, PULL, LEGS, PUSH, PULL, LEGS] }
};

/** The split for a number of training days a week. Every split from 2 days up hits each main group twice. */
export function splitFor(days) {
  const s = SPLITS[days];
  return s ? { name: s.name, sessions: s.sessions.map(x => ({ name: x.name, groups: [...x.groups] })) } : null;
}

/** Main groups a draft trains fewer than twice a week: [{ group, sessions }]. Nothing is asked of one training day. */
export function frequencyGaps(bundle, days, lookup = LIB_BY_ID) {
  if (!Number.isInteger(days) || days < 2 || !record(bundle) || !Array.isArray(bundle.routines)) return [];
  const custom = new Map((Array.isArray(bundle.customEx) ? bundle.customEx : []).filter(c => c && typeof c.id === 'string').map(c => [c.id, c]));
  const seen = Object.fromEntries(MAIN_GROUPS.map(g => [g, 0]));
  for (const r of bundle.routines) {
    const hit = new Set();
    for (const e of Array.isArray(r.ex) ? r.ex : []) {
      const lib = lookup.get(e.id) || custom.get(e.id) || null;
      const g = lib && GROUP_OF[String(lib.bp || '')];
      if (g) hit.add(g);
    }
    for (const g of hit) if (g in seen) seen[g] += 1;
  }
  return MAIN_GROUPS.filter(g => seen[g] < 2).map(g => ({ group: g, sessions: seen[g] }));
}

/* ---------- what goes to the AI ---------- */

/**
 * The job body handed to n8n: an allow-list of structured answers and nothing else. No name, e-mail, date
 * of birth, height, weight, free text, workouts, measurements, chats or photos. `equipment` and
 * `daysPerWeek` are what the validator will hold the draft to.
 */
export function draftPayload(rec, now = Date.now()) {
  const a = rec.answers;
  return {
    v: 1,
    goal: a.goal,
    target: a.target ? { kg: a.target.kg, weeks: a.target.weeks } : null,
    daysPerWeek: a.days,
    split: splitFor(a.days),
    minutes: a.minutes,
    gym: a.gym,
    equipment: [...EQUIPMENT_FOR[a.gym]],
    experience: a.experience,
    job: a.job,
    injuries: [...a.injuries],
    avoid: avoidFor(a.injuries),
    allergies: [...a.allergies],
    diet: a.diet,
    meals: a.meals,
    ageBand: ageBand(ageOf(a.dob, now)),
    sex: a.sex
  };
}

/* ---------- injuries against exercises ---------- */

// Deliberately broad: a rule that flags too much costs the trainer one typed reason, a rule that flags too
// little puts a loaded joint in someone's plan. Matched on the catalogue's name and body part, and on the
// name of the person's own exercises.
const INJURY_RULES = {
  knee: { re: /squat|lunge|jump|leg press|leg extension|step[- ]?up|\bbox\b|\bhop\b|sprint|\brun|burpee|pistol|sissy|hack|plyo/i },
  shoulder: { bp: ['shoulders'], re: /overhead|shoulder press|military|\bdips?\b|upright row|snatch|jerk|handstand|behind (the )?neck|arnold|push press/i },
  'lower-back': { re: /deadlift|good morning|bent[- ]?over|back extension|hyperextension|\bclean\b|snatch|swing|superman|sit[- ]?up|russian twist|barbell row|t[- ]?bar/i },
  neck: { bp: ['neck'], re: /behind (the )?neck|\bneck\b|shrug|headstand/i },
  wrist: { bp: ['lower arms'], re: /wrist|push[- ]?up|handstand|plank|front squat|\bclean\b|\bdips?\b|burpee/i },
  hip: { re: /lunge|squat|sumo|hip thrust|hip abduct|hip adduct|split|bridge|clam/i }
};

/** Exercises in a plan bundle that load a ticked injury area: [{ routine, routineName, ex, name, injuries }]. */
export function exerciseConflicts(bundle, injuries, lookup = LIB_BY_ID) {
  const out = [];
  const areas = (injuries || []).filter(i => INJURY_RULES[i]);
  if (!areas.length || !record(bundle) || !Array.isArray(bundle.routines)) return out;
  const custom = new Map((Array.isArray(bundle.customEx) ? bundle.customEx : []).filter(c => c && typeof c.id === 'string').map(c => [c.id, c]));
  for (const r of bundle.routines) {
    for (const e of Array.isArray(r.ex) ? r.ex : []) {
      const lib = lookup.get(e.id) || custom.get(e.id) || null;
      const name = lib ? String(lib.n || '') : '';
      const bp = lib ? String(lib.bp || '') : '';
      const hit = areas.filter(i => INJURY_RULES[i].re.test(name) || (INJURY_RULES[i].bp || []).includes(bp));
      if (hit.length) out.push({ routine: r.id, routineName: r.name, ex: e.id, name, injuries: hit });
    }
  }
  return out;
}
export const conflictKey = c => `${c.routine}:${c.ex}`;

// The words the AI is told to keep out of a plan, per ticked injury. The code still checks the draft against
// the full rules above, so this list only has to steer the AI, not decide.
const AVOID_WORDS = {
  knee: ['squat', 'lunge', 'jump', 'leg press', 'leg extension', 'step-up', 'box', 'hop', 'sprint', 'run', 'burpee', 'pistol', 'sissy', 'hack', 'plyometric'],
  shoulder: ['overhead press', 'shoulder press', 'military press', 'dip', 'upright row', 'snatch', 'jerk', 'handstand', 'behind the neck', 'arnold', 'push press', 'any exercise for the shoulders'],
  'lower-back': ['deadlift', 'good morning', 'bent-over', 'back extension', 'hyperextension', 'clean', 'snatch', 'swing', 'superman', 'sit-up', 'russian twist', 'barbell row', 't-bar'],
  neck: ['behind the neck', 'neck', 'shrug', 'headstand'],
  wrist: ['wrist', 'push-up', 'handstand', 'plank', 'front squat', 'clean', 'dip', 'burpee'],
  hip: ['lunge', 'squat', 'sumo', 'hip thrust', 'hip abduction', 'hip adduction', 'split', 'bridge', 'clam']
};

/** What to keep out of the plan, for the injuries ticked: { knee: [words], ... }. "other" is for the trainer only. */
export function avoidFor(injuries) {
  const out = {};
  for (const i of Array.isArray(injuries) ? injuries : []) if (AVOID_WORDS[i]) out[i] = [...AVOID_WORDS[i]];
  return out;
}

/** The plan without the exercises that load a ticked injury, and a list of what was taken out. */
export function stripConflicts(bundle, injuries, lookup = LIB_BY_ID) {
  const conflicts = exerciseConflicts(bundle, injuries, lookup);
  if (!conflicts.length) return { bundle, removed: [] };
  const drop = new Set(conflicts.map(conflictKey));
  const next = structuredClone(bundle);
  for (const r of next.routines) r.ex = (Array.isArray(r.ex) ? r.ex : []).filter(e => !drop.has(`${r.id}:${e.id}`));
  return { bundle: next, removed: conflicts };
}

/** Which conflicts have no override with a typed reason. */
export function unresolvedConflicts(conflicts, overrides) {
  const given = new Map((Array.isArray(overrides) ? overrides : [])
    .filter(o => record(o) && typeof o.routine === 'string' && typeof o.ex === 'string' && typeof o.reason === 'string' && o.reason.trim().length >= 5)
    .map(o => [`${o.routine}:${o.ex}`, o.reason.trim().slice(0, 200)]));
  return conflicts.filter(c => !given.has(conflictKey(c)));
}

/* ---------- drafts (db.drafts[trainerId][traineeId], db.draftLog) ---------- */

const draftsOfTrainer = (db, trainerId) => (db.drafts && record(db.drafts[trainerId]) ? db.drafts[trainerId] : {});
export const getDraft = (db, trainerId, traineeId) => draftsOfTrainer(db, trainerId)[traineeId] || null;

/** Where a draft's job stands now. A job nobody answered in five minutes reads as failed. */
export function jobStatus(draft, now = Date.now()) {
  if (!draft || !draft.job) return 'none';
  if (draft.job.status === 'queued' && now - draft.job.at > JOB_TIMEOUT_MS) return 'failed';
  return draft.job.status;
}

/** Whether the trainer may ask for another draft for this trainee, and counts it when they do. */
export function draftQuota(db, trainerId, traineeId, now = Date.now()) {
  const log = (db.draftLog || []).filter(e => now - e.at < DAY_MS);
  if (log.filter(e => e.trainerId === trainerId).length >= MAX_DRAFTS_PER_TRAINER_DAY) return { error: 'you have asked for as many drafts as you can today', code: 'quota-trainer' };
  if (log.filter(e => e.traineeId === traineeId).length >= MAX_DRAFTS_PER_TRAINEE_DAY) return { error: 'this person has had as many drafts as they can have today', code: 'quota-trainee' };
  return { ok: true };
}

/**
 * Queue a draft job. Refused while one is still waiting. A draft that already has content keeps it until the
 * new one arrives, so the trainer is never left with nothing.
 */
export function startJob(db, { trainerId, traineeId, intakeV, jobId, now = Date.now() }) {
  const prev = getDraft(db, trainerId, traineeId);
  if (prev && jobStatus(prev, now) === 'queued') return { error: 'a draft is already being written', code: 'busy' };
  const quota = draftQuota(db, trainerId, traineeId, now);
  if (quota.error) return quota;
  db.drafts = db.drafts || {};
  db.drafts[trainerId] = db.drafts[trainerId] || {};
  const base = prev && prev.status !== 'sent' ? prev : null;
  const draft = {
    id: base ? base.id : jobId, status: 'draft', createdAt: base ? base.createdAt : now, updatedAt: now,
    intakeV: base ? base.intakeV : intakeV, bundle: base ? base.bundle : null, openedByTrainer: base ? base.openedByTrainer : false,
    job: { id: jobId, status: 'queued', at: now, intakeV }
  };
  db.drafts[trainerId][traineeId] = draft;
  db.draftLog = (db.draftLog || []).filter(e => now - e.at < 2 * DAY_MS);
  db.draftLog.push({ trainerId, traineeId, at: now });
  return { ok: true, draft };
}

/** Which draft a job belongs to: { trainerId, traineeId, draft } or null. */
export function findJob(db, jobId) {
  if (typeof jobId !== 'string' || !jobId) return null;
  for (const [trainerId, byTrainee] of Object.entries(db.drafts || {})) {
    for (const [traineeId, draft] of Object.entries(byTrainee || {})) if (draft && draft.job && draft.job.id === jobId) return { trainerId, traineeId, draft };
  }
  return null;
}

/** The job's answer arrives: the validated bundle becomes the draft. A second answer for the same job changes nothing. */
export function fulfilJob(db, jobId, bundle, now = Date.now(), removed = []) {
  const f = findJob(db, jobId);
  if (!f) return { error: 'no such job', code: 'no-job' };
  const { draft } = f;
  if (draft.job.status === 'done') return { ok: true, again: true, ...f };
  if (jobStatus(draft, now) !== 'queued') return { error: 'that job has run out of time', code: 'expired' };
  if (JSON.stringify(bundle).length > MAX_DRAFT_BYTES) return { error: 'the draft is too large', code: 'too-large' };
  draft.bundle = bundle;
  draft.removed = Array.isArray(removed) ? removed.slice(0, 40) : [];
  draft.intakeV = draft.job.intakeV;
  draft.openedByTrainer = false;
  draft.updatedAt = now;
  draft.job = { ...draft.job, status: 'done', doneAt: now };
  return { ok: true, ...f };
}

/** The job could not be run (the n8n call failed). Shown as failed; the trainer can ask again. */
export function failJob(draft, why = 'unavailable', now = Date.now()) {
  if (draft && draft.job && draft.job.status === 'queued') draft.job = { ...draft.job, status: 'failed', why: String(why).slice(0, 60), doneAt: now };
}

export const isStale = (draft, rec) => !!draft && !!rec && draft.intakeV !== rec.v;

/** The trainer's edits to a draft's plan, already validated by the caller. */
export function saveEdit(draft, bundle, now = Date.now()) {
  if (JSON.stringify(bundle).length > MAX_DRAFT_BYTES) return { error: 'the draft is too large', code: 'too-large' };
  draft.bundle = bundle;
  draft.updatedAt = now;
  return { ok: true };
}

/** What a trainer is shown of a draft. */
export function draftView(draft, rec, now = Date.now()) {
  if (!draft) return null;
  const flags = intakeFlags(rec, now);
  const conflicts = draft.bundle && rec ? exerciseConflicts(draft.bundle, rec.answers.injuries) : [];
  return {
    id: draft.id, status: draft.status, job: { status: jobStatus(draft, now), at: draft.job ? draft.job.at : null },
    stale: isStale(draft, rec), opened: !!draft.openedByTrainer, createdAt: draft.createdAt, updatedAt: draft.updatedAt,
    bundle: draft.bundle, flags, conflicts,
    frequency: draft.bundle && rec ? frequencyGaps(draft.bundle, rec.answers.days) : [],
    removed: Array.isArray(draft.removed) ? draft.removed : []
  };
}

/**
 * May this draft go to the trainee now? { ok } or { error, code }. Needs: a plan, not already sent, opened by the
 * trainer, written from the intake as it stands, every flag acknowledged, and every injury conflict explained.
 */
export function checkSend(draft, rec, { acks, overrides, now = Date.now() } = {}) {
  if (!draft || !draft.bundle) return { error: 'there is no draft to send', code: 'no-draft' };
  if (draft.status === 'sent') return { error: 'this draft has already been sent', code: 'sent' };
  if (jobStatus(draft, now) === 'queued') return { error: 'a new draft is still being written', code: 'busy' };
  if (!draft.openedByTrainer) return { error: 'open the draft and read it first', code: 'not-opened' };
  if (isStale(draft, rec)) return { error: 'the answers changed after this draft was written: ask for a new one', code: 'stale' };
  const have = new Set(Array.isArray(acks) ? acks.filter(x => typeof x === 'string') : []);
  const need = intakeFlags(rec, now).map(f => f.code);
  if (frequencyGaps(draft.bundle, rec.answers.days).length) need.push('frequency');
  const missing = need.filter(c => !have.has(c));
  if (missing.length) return { error: 'tick every flag to show you have read it', code: 'flags', missing };
  const conflicts = exerciseConflicts(draft.bundle, rec.answers.injuries);
  const open = unresolvedConflicts(conflicts, overrides);
  if (open.length) return { error: 'some exercises load an injury they ticked: replace them, or say why they stay', code: 'conflict', conflicts: open };
  return { ok: true, conflicts };
}

/* ---------- when the link or the account goes ---------- */

/** One trainee's drafts under every trainer. */
export function dropDraftsForTrainee(db, traineeId) {
  for (const [trainerId, byTrainee] of Object.entries(db.drafts || {})) {
    if (byTrainee && traineeId in byTrainee) delete byTrainee[traineeId];
    if (!byTrainee || !Object.keys(byTrainee).length) delete db.drafts[trainerId];
  }
}
/** One trainee's drafts under one trainer (the link broke or changed). */
export function dropDraftsBetween(db, trainerId, traineeId) {
  const by = draftsOfTrainer(db, trainerId);
  if (traineeId in by) delete by[traineeId];
  if (db.drafts && db.drafts[trainerId] && !Object.keys(db.drafts[trainerId]).length) delete db.drafts[trainerId];
}
/** Everything a trainer holds. */
export function dropDraftsOfTrainer(db, trainerId) {
  if (db.drafts) delete db.drafts[trainerId];
}
/** An account goes: its intake, the drafts about it, and the drafts it held as a trainer. */
export function dropIntakeData(db, uid) {
  if (db.intake) delete db.intake[uid];
  dropDraftsForTrainee(db, uid);
  dropDraftsOfTrainer(db, uid);
}
