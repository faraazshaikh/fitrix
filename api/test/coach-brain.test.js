import { test } from 'node:test';
import assert from 'node:assert/strict';
import { brainFacts, trendSeries, situation, KCAL_PER_KG } from '../coach-brain.js';
import { addDays } from '../week-core.js';

const TODAY = '2026-12-20'; // a Sunday
const yday = addDays(TODAY, -1);
// Daily weigh-ins for `n` days up to yesterday, starting at `start` kg and moving `perDay` kg a day.
const weights = (n, start, perDay = 0, noise = 0) =>
  Array.from({ length: n }, (_, i) => ({ d: addDays(yday, -(n - 1 - i)), w: start + perDay * i + (i % 2 ? noise : -noise) }));
// Food logged on the last `n` days at `kcal` and `p`.
const food = (n, kcal, p = 150) => {
  const days = {};
  for (let i = 0; i < n; i++) days[addDays(yday, -i)] = { food: [{ kcal, p }] };
  return days;
};
const waist = (pairs) => pairs.map(([back, cm]) => ({ d: addDays(TODAY, -back), waist: cm }));

test('the trend smooths a one-day water swing: 1.5 kg up for one day moves it 0.15 kg', () => {
  const bw = [...weights(20, 80), { d: yday, w: 81.5 }].filter((e, i, a) => !(e.d === yday && e.w === 80));
  const t = trendSeries(bw, yday);
  assert.ok(Math.abs(t[yday] - 80.15) < 0.01, String(t[yday]));
});

test('real expenditure: steady weight on 2,400 kcal means burning about 2,400', () => {
  const f = brainFacts({ S: { bodyweight: weights(40, 80), sex: 'male' }, doc: { days: food(21, 2400) }, targets: { kcal: 2400, p: 150 }, goal: 'recomp', today: TODAY });
  assert.equal(f.expenditure.kcal, 2400);
  assert.equal(f.expenditure.confidence, 'high');
});

test('real expenditure: losing on 2,000 kcal means burning more than 2,000, by the stored-energy maths', () => {
  // 0.05 kg a day down for 40 days, eating 2,000.
  const f = brainFacts({ S: { bodyweight: weights(40, 84, -0.05), sex: 'male' }, doc: { days: food(21, 2000) }, targets: { kcal: 2000 }, goal: 'lose', today: TODAY });
  assert.ok(f.expenditure.kcal > 2000 && f.expenditure.kcal < 2000 + 0.06 * KCAL_PER_KG, String(f.expenditure.kcal));
});

test('no expenditure without enough logged days or weigh-ins', () => {
  assert.equal(brainFacts({ S: { bodyweight: weights(40, 80) }, doc: { days: food(9, 2400) }, goal: 'recomp', today: TODAY }).expenditure, null);
  assert.equal(brainFacts({ S: { bodyweight: weights(3, 80) }, doc: { days: food(21, 2400) }, goal: 'recomp', today: TODAY }).expenditure, null);
});

test('recomp on track: weight holds, waist down', () => {
  const f = brainFacts({ S: { bodyweight: weights(40, 80, 0, 0.3), measurements: waist([[0, 88], [14, 89]]), sex: 'male' }, doc: { days: food(7, 2400) }, targets: { kcal: 2400 }, goal: 'recomp', today: TODAY });
  assert.equal(f.situation, 'on-track');
  assert.deepEqual(f.moves.map(m => [m.kcal, m.to]), [[0, 2400]]);
  assert.equal(f.waist.change14, -1);
});

test('recomp losing too fast: the coach may only add calories', () => {
  const f = brainFacts({ S: { bodyweight: weights(40, 84, -0.1), sex: 'male' }, doc: { days: food(7, 1800) }, targets: { kcal: 1800 }, goal: 'recomp', today: TODAY });
  assert.equal(f.situation, 'losing-too-fast');
  assert.ok(f.moves.every(m => m.kcal >= 0) && f.moves.some(m => m.kcal > 0), 'only additions, plus keep as is');
});

test('recomp gaining fat: weight and waist up, a small cut allowed', () => {
  const f = brainFacts({ S: { bodyweight: weights(40, 78, 0.05), measurements: waist([[1, 90], [15, 89]]), sex: 'male' }, doc: { days: food(7, 2800) }, targets: { kcal: 2800 }, goal: 'recomp', today: TODAY });
  assert.equal(f.situation, 'gaining-fat');
  assert.deepEqual(f.moves.map(m => m.kcal), [-100, -150, 0]);
});

test('no cut ever goes under the floor: 1,200 for a woman', () => {
  const s = situation({ goal: 'recomp', sex: 'female', targets: { kcal: 1250 }, weight: { weighIns14: 14, ratePct: 0.5, trend: 60 }, waist: { change14: 1, change28: 1 }, adherence: { daysLogged: 7, kcalVsTargetPct: 0 }, recovery: {} });
  assert.equal(s.situation, 'gaining-fat');
  assert.deepEqual(s.moves.map(m => [m.kcal, m.to]), [[0, 1250]], 'both cuts would go under 1,200, so only "no change" is left');
});

test('poor recovery comes before any cut', () => {
  const f = brainFacts({
    S: { bodyweight: weights(40, 78, 0.05), measurements: waist([[1, 90], [15, 89]]), sex: 'male' },
    doc: { days: food(7, 2800), health: { [addDays(TODAY, -6)]: { sleep: 330, rhr: 66 }, '2026-12-07': { rhr: 60 }, '2026-11-30': { rhr: 60 } } },
    targets: { kcal: 2800 }, goal: 'recomp', today: TODAY,
  });
  assert.equal(f.situation, 'recover');
  assert.ok(f.recovery.sleepLow && f.recovery.rhrUp);
  assert.ok(f.moves.every(m => m.kcal >= 0));
});

test('not enough data: says what is missing and allows no change', () => {
  assert.equal(brainFacts({ S: { bodyweight: weights(3, 80) }, doc: { days: food(7, 2000) }, targets: { kcal: 2000 }, goal: 'recomp', today: TODAY }).situation, 'need-weigh-ins');
  assert.equal(brainFacts({ S: { bodyweight: weights(30, 80) }, doc: { days: food(3, 2000) }, targets: { kcal: 2000 }, goal: 'recomp', today: TODAY }).situation, 'need-logging');
  assert.equal(brainFacts({ S: { bodyweight: weights(30, 80) }, doc: { days: food(7, 2000) }, targets: { kcal: 2000 }, goal: null, today: TODAY }).situation, 'need-goal');
});

test('no target: the coach cannot move one, and says so', () => {
  const f = brainFacts({ S: { bodyweight: weights(40, 84, -0.1) }, doc: { days: food(7, 1800) }, goal: 'recomp', today: TODAY });
  assert.deepEqual(f.moves.map(m => [m.kcal, m.to]), [[0, null]]);
  assert.ok(f.reasons.some(r => r.includes('No calorie target')));
});

test('protein range from the trend weight, today and yesterday ignored for food', () => {
  const days = { ...food(7, 2000, 120), [TODAY]: { food: [{ kcal: 9999, p: 999 }] } };
  const f = brainFacts({ S: { bodyweight: weights(30, 80) }, doc: { days }, targets: { kcal: 2000, p: 140 }, goal: 'recomp', today: TODAY });
  assert.equal(f.adherence.kcalAvg, 2000, "today's half-logged day is not counted");
  assert.deepEqual(f.protein, { min: 128, max: 176, suggested: 144, move: null }, 'target 140 is in range: no protein button');
  assert.equal(f.adherence.proteinPerKg, 1.5);
});

test('junk in the data is skipped, never thrown on', () => {
  const f = brainFacts({ S: { bodyweight: [null, { d: 'x', w: 80 }, { d: yday, w: 'heavy' }], measurements: [{ d: yday, waist: 5000 }], workouts: 'no' }, doc: { days: { [yday]: { food: 'x' } }, health: null }, goal: 'nonsense', today: TODAY });
  assert.equal(f.goal, null);
  assert.equal(f.weight.trend, null);
  assert.equal(f.waist.cm, null);
});

// v4: adherence-neutral targets and the gates no conversation can talk round.
const steady = (extra = {}) => brainFacts({ S: { bodyweight: weights(40, 80), sex: 'male', ...extra.S }, doc: { days: food(21, 2400), ...extra.doc }, targets: { kcal: 2800, p: 150 }, targetsFrom: extra.from || 'own', goal: 'recomp', today: TODAY });

test('adherence-neutral: target 2,800 but real burn 2,400 -> recommend -150 (the smoothing cap), not -400', () => {
  const f = steady();
  const rec = f.moves.find(m => m.recommended);
  assert.equal(rec.kcal, -150);
  assert.ok(f.moves.some(m => m.kcal === 0), 'keep as is is always there');
  assert.ok(f.reasons.some(r => r.includes('2400 kcal')), 'the reason names the real burn');
});

test('a trainer\'s targets are never changed by the coach', () => {
  const f = steady({ from: 'plan' });
  assert.deepEqual(f.moves.map(m => m.kcal), [0]);
  assert.equal(f.protein.move, null);
  assert.ok(f.reasons.some(r => r.includes('trainer')));
});

test('one calorie change a week: a change 3 days ago blocks another until day 7', () => {
  assert.deepEqual(steady({ doc: { coach: { lastMoveOn: addDays(TODAY, -3) } } }).moves.map(m => m.kcal), [0]);
  assert.ok(steady({ doc: { coach: { lastMoveOn: addDays(TODAY, -7) } } }).moves.some(m => m.kcal === -150), 'seven days on, allowed again');
});

test('after an eating red flag, no cut is offered until the date passes', () => {
  const f = steady({ doc: { coach: { noCutUntil: addDays(TODAY, 20) } } });
  assert.ok(f.moves.every(m => m.kcal >= 0));
  assert.ok(steady({ doc: { coach: { noCutUntil: addDays(TODAY, -1) } } }).moves.some(m => m.kcal < 0));
});

test('step target from the band\'s week, protein button when the target is under the range', () => {
  const f = brainFacts({ S: { bodyweight: weights(30, 80) }, doc: { days: food(7, 2000), health: { [addDays(TODAY, -6)]: { steps: 6300 } } }, targets: { kcal: 2000, p: 90 }, goal: 'recomp', today: TODAY });
  assert.equal(f.stepTarget, 8500);
  assert.equal(f.protein.move, 144);
});

test('an lb profile (weights stored in lb) gives the same kg facts as a kg one', () => {
  const kg = brainFacts({ S: { bodyweight: weights(40, 84, -0.05), sex: 'male' }, doc: { days: food(21, 2000) }, targets: { kcal: 2000 }, goal: 'lose', today: TODAY });
  const inLb = weights(40, 84, -0.05).map(e => ({ ...e, w: e.w * 2.2046226218 }));
  const lb = brainFacts({ S: { unit: 'lb', bodyweight: inLb, sex: 'male' }, doc: { days: food(21, 2000) }, targets: { kcal: 2000 }, goal: 'lose', today: TODAY });
  assert.equal(lb.weight.trend, kg.weight.trend);
  assert.deepEqual(lb.expenditure, kg.expenditure);
  assert.deepEqual(lb.moves, kg.moves);
});

/* C4 (audit 2026-12-23): the burn sets the size of a change, the week sets its direction. */
const week3 = ({ goal, perDay = 0, start = 80, ate, target, waists = [], doc = {} }) => brainFacts({ S: { bodyweight: weights(60, start, perDay), measurements: waist(waists), sex: 'male' }, doc: { days: food(21, ate), ...doc }, targets: { kcal: target, p: 150 }, goal, today: TODAY });

test('C4: losing too fast never gets a cut, even when the target sits above the real burn', () => {
  for (const goal of ['recomp', 'lose']) {
    const f = week3({ goal, perDay: -0.14, start: 88, ate: 1600, target: 3200 });
    assert.equal(f.situation, 'losing-too-fast', goal);
    assert.equal(f.expenditure.confidence, 'high');
    assert.ok(f.moves.every(m => m.kcal >= 0), JSON.stringify(f.moves));
    assert.ok(f.reasons.some(r => /under your target/.test(r)), 'says why: they eat under the target');
  }
});

test('C4: gaining too fast never gets more calories, even when the target sits under the real burn', () => {
  const f = week3({ goal: 'gain', perDay: 0.1, start: 74, ate: 3200, target: 2200 });
  assert.equal(f.situation, 'gaining-too-fast');
  assert.ok(f.moves.every(m => m.kcal <= 0), JSON.stringify(f.moves));
});

test('C4: on track means no change', () => {
  const f = week3({ goal: 'recomp', ate: 2400, target: 2800, waists: [[0, 88], [14, 89]] });
  assert.equal(f.situation, 'on-track');
  assert.deepEqual(f.moves.map(m => [m.kcal, m.recommended]), [[0, true]]);
});

test('H2: a hold leaves "no change" only, with no protein or step target, until its day', () => {
  const held = week3({ goal: 'recomp', ate: 2400, target: 2800, doc: { coach: { holdUntil: addDays(TODAY, 1) } } });
  assert.deepEqual(held.moves.map(m => m.kcal), [0]);
  assert.equal(held.protein.move, null);
  assert.equal(held.stepTarget, null);
  const after = week3({ goal: 'recomp', ate: 2400, target: 2800, doc: { coach: { holdUntil: TODAY } } });
  assert.ok(after.moves.some(m => m.kcal === -150));
});
