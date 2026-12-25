/* The first setup (api/setup.js): which answers are kept, the targets they lead to, and what no answer
 * can talk round. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanSetup, workOut, saveSetup, skipSetup, setupState, coachLimit, cutsPaused, ageOf, weightAtFat, GOALS, HEALTH } from '../setup.js';
import { targetsFor, FLOOR_KCAL } from '../nutrition.js';
import { brainFacts } from '../coach-brain.js';

const NOW = Date.UTC(2026, 11, 25);
const RAW = { goal: 'recomp', sex: 'male', dob: '1994-03-12', heightCm: 172, weightKg: 78, days: 3, minutes: 60, place: 'full', experience: 'regular', job: 'desk', injuries: [], allergies: [], diet: 'non-veg', meals: 3, dislikes: '', health: [], fat: { now: 25, goal: 18 } };
const clean = (over = {}) => { const r = cleanSetup({ ...RAW, ...over }, NOW); assert.equal(r.error, undefined, r.error); return r.answers; };
const out = (over, opts = {}) => workOut(clean(over), { now: NOW, ...opts });

test('every goal: the approved numbers', () => {
  // 10 x 78 + 6.25 x 172 - 5 x 32 + 5 = 1,700; x 1.375 = 2,337.5
  assert.deepEqual(Object.fromEntries(GOALS.map(g => [g, out({ goal: g }).targets.kcal])), { lose: 1940, fat: 1940, gain: 2640, recomp: 2220, strength: 2340, general: 2340, endurance: 2340 });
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
  for (const h of HEALTH.filter(x => x !== 'pregnant' && x !== 'eating')) for (const goal of ['lose', 'recomp']) {
    const r = out({ goal, health: [h] }); assert.equal(r.held, 'health'); assert.equal(r.targets.kcal, 2340);
  }
  assert.equal(out({ goal: 'gain', health: ['heart'] }).held, null);
});
test('an eating disorder, now or before: no number at all, and no doctor\'s "fine" brings one back', () => {
  for (const goal of GOALS) assert.deepEqual(out({ goal, health: ['eating'], doctorOk: true }), { targets: null, burn: null, real: false, held: 'eating' });
});
test('kidney disease: calories, and no protein number, also when the doctor is fine with the goal', () => {
  const r = out({ goal: 'lose', health: ['kidney'] }); assert.deepEqual(r.targets, { kcal: 2340 }); assert.equal(r.noProtein, true); assert.equal(r.held, 'health');
  assert.deepEqual(out({ goal: 'lose', health: ['kidney'], doctorOk: true }).targets, { kcal: 1940 });
});
test('a doctor who is fine with it lets the cut through, but not where a doctor said no exercise', () => {
  for (const h of ['heart', 'blood-pressure', 'chest-pain', 'diabetes', 'medication']) assert.equal(out({ goal: 'lose', health: [h], doctorOk: true }).targets.kcal, 1940, h);
  assert.equal(out({ goal: 'lose', health: ['heart', 'doctor-advised-against'], doctorOk: true }).held, 'health');
  assert.equal(clean({ health: [], doctorOk: true }).doctorOk, false); assert.equal(clean({ health: ['heart'], doctorOk: 'yes' }).doctorOk, false);
  // It never talks round low weight, or a hold after a talk with Coach.
  assert.equal(out({ goal: 'lose', heightCm: 180, weightKg: 58, health: ['heart'], doctorOk: true }).held, 'thin'); assert.equal(out({ goal: 'lose', health: ['heart'], doctorOk: true }, { paused: true }).held, 'paused');
});
test('a body fat goal: the weight it stands for, about how long, and its limits', () => {
  // 78 kg at 25% is 58.5 kg without the fat; at 18% that is 71.3 kg. 6.7 kg x 7,700 at 398 a day (the target is rounded to tens) is 19 weeks.
  assert.equal(weightAtFat(78, 25, 18), 71.3);
  assert.deepEqual(out({ goal: 'fat' }).fat, { now: 25, goal: 18, toKg: 71.3, weeks: 19 });
  assert.equal(out({ goal: 'fat', health: ['heart'] }).fat.weeks, null, 'no cut, no date');
  const code = (fat, over = {}) => cleanSetup({ ...RAW, goal: 'fat', ...over, fat }, NOW).error;
  assert.match(code(undefined), /now/); assert.match(code({ now: 25 }), /10% or more/); assert.match(code({ now: 25, goal: 9 }), /10% or more/); assert.equal(code({ now: 25, goal: 10 }), undefined);
  assert.match(code({ now: 30, goal: 17 }, { sex: 'female' }), /18% or more/); assert.match(code({ now: 15, goal: 15 }), /under what it is now/); assert.match(code({ now: 15, goal: 20 }), /under what it is now/);
  assert.match(code({ now: 30, goal: 12 }, { heightCm: 185, weightKg: 75 }), /healthy weight/);
  assert.equal(clean({ goal: 'lose' }).fat, undefined, 'kept with that goal only');
  const doc = {}, a = clean({ goal: 'fat' }); saveSetup(doc, a, workOut(a, { now: NOW }), { now: NOW }); assert.equal(doc.goal, 'lose');
  // Coach stops cutting once that weight is reached.
  assert.equal(coachLimit(doc, 75), null); assert.equal(coachLimit(doc, 71.3), 'no-cut');
});
test('what is typed under "Something else" is kept only with it ticked, short and on one line', () => {
  const a = clean({ injuries: ['other'], injuryNote: ' left\nankle ', allergies: ['nuts'], allergyNote: 'kiwi', diet: 'other', dietNote: 'x'.repeat(300) });
  assert.equal(a.injuryNote, 'left ankle'); assert.equal(a.allergyNote, ''); assert.equal(a.dietNote.length, 200);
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
  const p = weeks(['pregnant'], { sex: 'female' }); assert.deepEqual(p.moves.map(m => m.kcal), [0]); assert.equal(p.protein, null); assert.equal(p.stepTarget, null);
  // What goes to the AI says nothing about why.
  for (const r of [...h.reasons, ...p.reasons]) assert.ok(!/diabet|pregnan|health|doctor/i.test(r), r);
  assert.equal(weeks([], { sex: 'female' }).sex, 'female', 'the setup says which floor counts');
});
test('coachLimit: what each health answer leaves Coach to offer', () => {
  const l = (health, doctorOk) => coachLimit({ setup: { answers: clean({ health, doctorOk }) } });
  for (const h of ['pregnant', 'eating', 'kidney', 'doctor-advised-against']) { assert.equal(l([h]), 'none', h); assert.equal(l([h], true), 'none', h); }
  assert.equal(l(['chest-pain']), 'none'); assert.equal(l(['chest-pain'], true), null);
  for (const h of ['heart', 'blood-pressure', 'diabetes', 'medication']) { assert.equal(l([h]), 'no-cut', h); assert.equal(l([h], true), null, h); }
});
test('coachLimit and cutsPaused', () => {
  assert.equal(coachLimit({}), null); assert.equal(coachLimit({ setup: { answers: clean({}) } }), null); assert.equal(coachLimit({ setup: { answers: clean({}) } }, 50), 'no-cut');
  assert.equal(cutsPaused({}, day(0)), false); assert.equal(cutsPaused({ coach: { holdUntil: day(1) } }, day(0)), true); assert.equal(cutsPaused({ coach: { holdUntil: day(0) } }, day(0)), false); assert.equal(cutsPaused({ coach: { noCutUntil: day(0) } }, day(0)), true);
});

test('several goals: one direction for the calories and for Coach, and an older app still works', () => {
  const go = (goal, goals) => { const doc = {}, a = clean({ goal, goals }); saveSetup(doc, a, workOut(a, { now: NOW }), { now: NOW }); return [a.goals.join(), doc.targets.kcal, doc.goal]; };
  assert.deepEqual(go('fat', ['gain', 'fat']), ['fat,gain', 2220, 'recomp']); assert.deepEqual(go('recomp', ['lose', 'gain']), ['lose,gain', 2220, 'recomp']);
  assert.deepEqual(go('lose', ['lose', 'strength', 'endurance']), ['lose,strength,endurance', 1940, 'lose']); assert.deepEqual(go('gain', ['gain', 'strength']), ['gain,strength', 2640, 'gain']);
  assert.deepEqual(go('strength', ['strength', 'endurance']), ['strength,endurance', 2340, 'maintain']);
  assert.deepEqual(go('lose', undefined), ['lose', 1940, 'lose']); assert.deepEqual(go('gain', ['fat', 'gain']), ['gain', 2640, 'gain'], 'one goal beside an older list: the one wins');
  assert.equal(cleanSetup({ ...RAW, goals: ['shred'] }, NOW).code, 'goal'); assert.equal(cleanSetup({ ...RAW, goals: 'lose' }, NOW).code, 'goal');
  const { goals, ...old } = clean({ goal: 'lose' }); assert.equal(goals.length, 1); assert.equal(workOut(old, { now: NOW }).targets.kcal, 1940, 'answers kept before');
  for (const h of ['heart', 'kidney']) assert.equal(out({ goal: 'fat', goals: ['fat', 'gain'], health: [h] }).held, 'health'); assert.equal(out({ goal: 'recomp', goals: ['lose', 'gain'], health: ['eating'] }).targets, null);
});
