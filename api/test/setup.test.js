/* The first setup (api/setup.js): which answers are kept, the targets they lead to, and what no answer
 * can talk round. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanSetup, workOut, saveSetup, skipSetup, setupState, coachLimit, cutsPaused, ageOf, GOALS, HEALTH } from '../setup.js';
import { targetsFor, FLOOR_KCAL } from '../nutrition.js';
import { brainFacts } from '../coach-brain.js';

const NOW = Date.UTC(2026, 11, 25);
const RAW = { goal: 'recomp', sex: 'male', dob: '1994-03-12', heightCm: 172, weightKg: 78, days: 3, minutes: 60, place: 'full', experience: 'regular', job: 'desk', injuries: [], allergies: [], diet: 'non-veg', meals: 3, dislikes: '', health: [] };
const clean = (over = {}) => { const r = cleanSetup({ ...RAW, ...over }, NOW); assert.equal(r.error, undefined, r.error); return r.answers; };
const out = (over, opts = {}) => workOut(clean(over), { now: NOW, ...opts });

test('every goal: the approved numbers', () => {
  // 10 x 78 + 6.25 x 172 - 5 x 32 + 5 = 1,700; x 1.375 = 2,337.5
  assert.deepEqual(Object.fromEntries(GOALS.map(g => [g, out({ goal: g }).targets.kcal])), { lose: 1940, gain: 2640, recomp: 2220, strength: 2340, general: 2340, endurance: 2340 });
  const r = out({});
  assert.equal(r.targets.p, 140); assert.equal(r.burn, 2340); assert.equal(r.held, null); assert.equal(r.real, false);
  const t = r.targets; assert.ok(Math.abs(t.p * 4 + t.c * 4 + t.f * 9 - t.kcal) <= 12, 'the macros add up to the calories');
});
test('the same resting energy and activity as a trainer\'s plan', () => {
  for (const [days, job, activity] of [[2, 'desk', 'light'], [5, 'feet', 'moderate'], [6, 'desk', 'high'], [6, 'heavy', 'extreme'], [3, 'heavy', 'moderate']]) {
    assert.equal(out({ goal: 'general', days, job }).targets.kcal, targetsFor({ sex: 'male', age: 32, heightCm: 172, weightKg: 78, activity, goal: 'maintain' }).targets.kcal);
  }
});
test('answers from the lists only; under 18 is refused; nobody is male by default', () => {
  const code = over => cleanSetup({ ...RAW, ...over }, NOW).code;
  assert.equal(code({ goal: 'shred' }), 'goal'); assert.equal(code({ sex: undefined }), 'sex'); assert.equal(code({ dob: '2008-12-26' }), 'adult'); assert.equal(code({ dob: '2008-12-25' }), undefined);
  assert.equal(code({ dob: '1994-02-30' }), 'dob'); assert.equal(code({ dob: '1890-01-01' }), 'dob'); assert.equal(code({ heightCm: '172' }), 'height'); assert.equal(code({ weightKg: 20 }), 'weight');
  assert.equal(code({ days: 7 }), 'days'); assert.equal(code({ minutes: 50 }), 'minutes'); assert.equal(code({ place: 'moon' }), 'place'); assert.equal(code({ diet: '' }), 'diet'); assert.equal(code({ meals: 1 }), 'meals');
  assert.equal(code({ injuries: ['knee', 'tail'] }), 'injuries'); assert.equal(code({ allergies: 'nuts' }), 'allergies'); assert.equal(code({ health: ['x'] }), 'health');
  assert.equal(cleanSetup(null).code, 'answers'); assert.equal(cleanSetup([]).code, 'answers');
  const a = clean({ extra: 1, allergies: ['soy', 'nuts', 'nuts'], dislikes: ' okra\n and\u0000 brinjal ' + 'x'.repeat(400) });
  assert.equal(a.extra, undefined); assert.deepEqual(a.allergies, ['nuts', 'soy']); assert.ok(a.dislikes.startsWith('okra and brinjal')); assert.equal(a.dislikes.length, 200);
  assert.equal(ageOf('1994-12-25', NOW), 32); assert.equal(ageOf('1994-12-26', NOW), 31);
});
test('any health answer: no cut, for the goals that cut', () => {
  for (const h of HEALTH.filter(x => x !== 'pregnant')) for (const goal of ['lose', 'recomp']) {
    const r = out({ goal, health: [h] }); assert.equal(r.held, 'health'); assert.equal(r.targets.kcal, 2340);
  }
  assert.equal(out({ goal: 'gain', health: ['heart'] }).held, null);
});
test('pregnant or breastfeeding: no calorie target at all, whatever the goal', () => {
  for (const goal of GOALS) assert.deepEqual(out({ goal, sex: 'female', health: ['pregnant'] }), { targets: null, burn: null, real: false, held: 'pregnant' });
});
test('underweight, or cuts on hold after a talk with Coach: no cut', () => {
  assert.equal(out({ goal: 'lose', heightCm: 180, weightKg: 58 }).held, 'thin'); assert.equal(out({ goal: 'lose', heightCm: 180, weightKg: 62 }).held, null);
  const r = out({ goal: 'lose' }, { paused: true }); assert.equal(r.held, 'paused'); assert.equal(r.targets.kcal, 2340);
});
test('a cut never goes under the floor or over 1% of body weight a week, across every size', () => {
  let floored = 0;
  for (const sex of ['male', 'female']) for (let weightKg = 40; weightKg <= 160; weightKg += 5) for (let heightCm = 145; heightCm <= 200; heightCm += 5) for (const dob of ['2005-01-01', '1980-01-01', '1945-01-01']) for (const goal of ['lose', 'recomp']) {
    const r = out({ sex, weightKg, heightCm, dob, goal });
    assert.ok(r.targets.kcal <= r.burn, 'never more than the burn');
    if (r.targets.kcal < r.burn) assert.ok(r.targets.kcal >= FLOOR_KCAL[sex], `${sex} ${weightKg} kg: ${r.targets.kcal}`);
    assert.ok((r.burn - r.targets.kcal) * 7 / 7700 <= weightKg * 0.0101 + 0.01);
    if (r.targets.kcal === FLOOR_KCAL[sex]) floored++;
    for (const k of ['p', 'c', 'f']) assert.ok(r.targets[k] >= 0);
  }
  assert.ok(floored > 0, 'the floor was reached at least once');
});
test('the real burn is used only when it is sure enough', () => {
  assert.equal(out({}, { expenditure: { kcal: 2600, confidence: 'high' } }).targets.kcal, 2470);
  assert.equal(out({}, { expenditure: { kcal: 2600, confidence: 'medium' } }).real, true);
  assert.equal(out({}, { expenditure: { kcal: 2600, confidence: 'low' } }).targets.kcal, 2220);
});
test('saving: answers, Coach\'s goal, targets, the water someone chose; a trainer\'s numbers stay', () => {
  const doc = { targets: { kcal: 1800, water: 3000 }, setupSkipped: 'x' }, a = clean({ goal: 'strength' });
  assert.equal(setupState({}), 'new'); assert.equal(setupState(doc), 'skipped');
  saveSetup(doc, a, workOut(a, { now: NOW }), { now: NOW });
  assert.equal(setupState(doc), 'done'); assert.equal(doc.goal, 'maintain'); assert.equal(doc.targets.kcal, 2340); assert.equal(doc.targets.water, 3000); assert.equal(doc.setupSkipped, undefined);
  const at = doc.setup.at; saveSetup(doc, a, workOut(a, { now: NOW }), { now: NOW + 1000 }); assert.equal(doc.setup.at, at); assert.notEqual(doc.setup.updatedAt, at);
  skipSetup(doc); assert.equal(setupState(doc), 'done', 'skipping later does not undo it');
  const plan = {}; saveSetup(plan, a, { targets: { kcal: 1 } }, { keepTargets: true, now: NOW }); assert.equal(plan.targets, undefined);
  const p = clean({ sex: 'female', health: ['pregnant'] }); saveSetup(doc, p, workOut(p, { now: NOW }), { now: NOW }); assert.equal(doc.targets, null);
});

// Coach is bound by the answers too, or a week later it would offer the cut the setup refused.
const day = n => new Date(NOW + n * 86400000).toISOString().slice(0, 10);
function weeks(health, over = {}) {
  const bodyweight = [], days = {};
  for (let i = -30; i <= 0; i++) { bodyweight.push({ d: day(i), w: 78 + (i % 2) * 0.2 }); if (i < 0) days[day(i)] = { food: [{ id: 'f' + i, kcal: 2300, p: 140 }] }; }
  const doc = { v: 1, days, targets: { kcal: 2300, p: 140 }, goal: 'lose', setup: { answers: clean({ goal: 'lose', health, ...over }) } };
  return brainFacts({ S: { unit: 'kg', bodyweight, measurements: [], workouts: [] }, doc, targets: doc.targets, goal: 'lose', today: day(0) });
}
test('Coach offers a cut to someone without a health answer, and none to someone with one', () => {
  assert.ok(weeks([]).moves.some(m => m.kcal < 0), 'the case would cut');
  const h = weeks(['diabetes']); assert.ok(h.moves.every(m => m.kcal >= 0)); assert.equal(h.limit, 'no-cut');
  const p = weeks(['pregnant'], { sex: 'female' }); assert.deepEqual(p.moves.map(m => m.kcal), [0]); assert.equal(p.protein.move, null);
  // What goes to the AI says nothing about why.
  for (const r of [...h.reasons, ...p.reasons]) assert.ok(!/diabet|pregnan|health|doctor/i.test(r), r);
  assert.equal(weeks([], { sex: 'female' }).sex, 'female', 'the setup says which floor counts');
});
test('coachLimit and cutsPaused', () => {
  assert.equal(coachLimit({}), null); assert.equal(coachLimit({ setup: { answers: clean({}) } }), null); assert.equal(coachLimit({ setup: { answers: clean({}) } }, 50), 'no-cut');
  assert.equal(cutsPaused({}, day(0)), false); assert.equal(cutsPaused({ coach: { holdUntil: day(1) } }, day(0)), true); assert.equal(cutsPaused({ coach: { holdUntil: day(0) } }, day(0)), false); assert.equal(cutsPaused({ coach: { noCutUntil: day(0) } }, day(0)), true);
});
