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
  const f = brainFacts({ S: { bodyweight: weights(40, 80), sex: 'male' }, doc: { days: food(28, 2400) }, targets: { kcal: 2400, p: 150 }, goal: 'recomp', today: TODAY });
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
const week3 = ({ goal, perDay = 0, start = 80, ate, target, waists = [], doc = {} }) => brainFacts({ S: { bodyweight: weights(60, start, perDay), measurements: waist(waists), sex: 'male' }, doc: { days: food(28, ate), ...doc }, targets: { kcal: target, p: 150 }, goal, today: TODAY });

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

/* H3 and M1 (audit 2026-12-23): half-logged days, too few weigh-ins, one bad night. Every person
   below is made up from a known true burn, so the answer can be checked against it. */
// Repeatable "random" water weight: about `sd` kg either way.
const jitter = (i, sd) => sd * 1.4 * Math.sin(i * 12.9898) * Math.cos(i * 4.1414 + 1);
// Someone who burns `burn` and eats `ate(back)` on each day; weight follows. `weighFrom`: days back
// of the first weigh-in. `logged(back)`: what they wrote down that day (null: nothing).
function human({ burn, ate, weighFrom = 60, logged = ate, sd = 0.3, every = 1, start = 80, foodDays = 28, ...rest }) {
  const bodyweight = [], days = {};
  let w = start;
  for (let back = 60; back >= 1; back--) {
    if (back <= weighFrom && back % every === 0) bodyweight.push({ d: addDays(TODAY, -back), w: w + jitter(back, sd) });
    const l = back <= foodDays ? logged(back) : null;
    if (l != null) days[addDays(TODAY, -back)] = { food: Array.isArray(l) ? l : [{ kcal: l, p: 140 }] };
    w += (ate(back) - burn) / KCAL_PER_KG;
  }
  return brainFacts({ S: { bodyweight, sex: 'male', measurements: rest.measurements }, doc: { days, health: rest.health || {}, coach: rest.coach }, targets: { kcal: rest.target || 2300, p: 150 }, goal: rest.goal || 'maintain', today: TODAY });
}
const near = (got, want, by, what) => assert.ok(Math.abs(got - want) <= by, `${what || 'burn'}: ${got}, true ${want}`);

test('H3: breakfast-only days are left out, the burn is right, and it is not called sure', () => {
  const f = human({ burn: 2300, ate: () => 2300, logged: b => (b % 3 === 0 ? 500 : 2300) });
  near(f.expenditure.kcal, 2300, 120);
  assert.equal(f.expenditure.confidence, 'low');
  assert.ok(f.expenditure.daysHalfLogged >= 8);
  assert.ok(f.moves.every(m => m.kcal >= 0), 'no cut out of missing food: ' + JSON.stringify(f.moves));
  assert.ok(f.reasons.some(r => /half logged/.test(r)), JSON.stringify(f.reasons));
  assert.equal(f.adherence.kcalAvg, 2300, 'the week\'s average leaves them out too');
  assert.equal(f.adherence.daysLogged + f.adherence.daysHalfLogged, 7);
});

test('H3: one or two half-logged days in four weeks do not spoil the burn or its use', () => {
  const f = human({ burn: 2400, ate: () => 2400, logged: b => (b === 12 || b === 20 ? 400 : 2400) });
  near(f.expenditure.kcal, 2400, 120);
  assert.notEqual(f.expenditure.confidence, 'low');
});

test('H3: a day without the dinner they always log is half logged, a light day with every meal is not', () => {
  const meals = (b, l, d) => [['breakfast', b], ['lunch', l], ['dinner', d]].filter(m => m[1]).map(([slot, kcal]) => ({ slot, kcal, p: 40 }));
  const f = human({ burn: 2200, ate: () => 2200, logged: b => (b === 3 ? meals(500, 900, 0) : b === 5 ? meals(400, 600, 600) : meals(500, 800, 900)) });
  assert.equal(f.adherence.daysHalfLogged, 1);
  assert.equal(f.adherence.daysLogged, 6);
});

test('H3: weighing for three weeks reads the burn as well as weighing for two months', () => {
  for (const weighFrom of [22, 30, 60]) {
    const f = human({ burn: 2670, ate: () => 1900, weighFrom, goal: 'lose' });
    near(f.expenditure.kcal, 2670, 130, 'weighing for ' + weighFrom + ' days');
  }
});

test('H3: a diet begun three weeks ago is seen, not smoothed away', () => {
  const f = human({ burn: 2670, ate: b => (b > 21 ? 2670 : 1900), foodDays: 21, goal: 'lose' });
  near(f.expenditure.kcal, 2670, 130);
  assert.ok(f.weight.ratePerWeek < -0.55, String(f.weight.ratePerWeek));
});

test('H3: losing too fast is caught in the first weeks of weighing', () => {
  const f = human({ burn: 2500, ate: () => 1700, weighFrom: 18, goal: 'recomp', target: 1700 });
  assert.equal(f.situation, 'losing-too-fast');
  assert.ok(f.moves.every(m => m.kcal >= 0));
});

test('H3: under three weeks of weigh-ins the burn is not used for a change, and Coach says so', () => {
  const f = human({ burn: 2300, ate: () => 2300, weighFrom: 17, target: 2800 });
  assert.equal(f.expenditure.confidence, 'low');
  assert.ok(!f.moves.some(m => m.recommended), JSON.stringify(f.moves));
  assert.ok(f.reasons.some(r => /not sure enough/.test(r) && /weigh-ins/.test(r)), JSON.stringify(f.reasons));
});

test('H3: weigh-ins that jump about lower the confidence', () => {
  const calm = human({ burn: 2300, ate: () => 2300, sd: 0.2 }), wild = human({ burn: 2300, ate: () => 2300, sd: 2.2 });
  assert.notEqual(calm.expenditure.confidence, 'low');
  assert.ok(!wild.expenditure || wild.expenditure.confidence === 'low');
});

test('H3: a mistyped weigh-in does not turn into a sure number', () => {
  const S = { bodyweight: weights(60, 80).map(e => (e.d === addDays(yday, -2) ? { ...e, w: 90 } : e)), sex: 'male' };
  const f = brainFacts({ S, doc: { days: food(28, 2300) }, targets: { kcal: 2300 }, goal: 'maintain', today: TODAY });
  assert.ok(!f.expenditure || f.expenditure.confidence === 'low', JSON.stringify(f.expenditure));
});

test('H3: a burn too low for their size means food is missing, whatever the days look like', () => {
  const f = human({ burn: 2500, ate: () => 2500, logged: () => 1300, target: 2500 });
  assert.ok(!f.expenditure || f.expenditure.confidence === 'low', JSON.stringify(f.expenditure));
  assert.ok(f.moves.every(m => m.kcal >= 0), 'no cut from it: ' + JSON.stringify(f.moves));
});

test('H3: two half-logged days in the week: no cut, even with weight and waist going up', () => {
  const f = human({ burn: 2300, ate: () => 2800, goal: 'recomp', target: 2800, measurements: waist([[1, 90], [15, 89]]), logged: b => (b === 2 || b === 4 ? 500 : 2800) });
  assert.equal(f.situation, 'gaining-fat');
  assert.deepEqual(f.moves.map(m => m.kcal), [0]);
});

test('M1: one bad night is not a bad week; four of them are', () => {
  const thisMon = addDays(TODAY, -6), lastMon = addDays(TODAY, -13);
  const usual = { sleep: 450, rhr: 60, steps: 9000, days: { sleep: 7, rhr: 7, steps: 7 } };
  const one = { sleep: 300, rhr: 70, steps: 1500, days: { sleep: 1, rhr: 1, steps: 1 } };
  const four = { ...one, days: { sleep: 4, rhr: 4, steps: 4 } };
  const run = wk => human({ burn: 2300, ate: () => 2300, health: { [thisMon]: wk, [lastMon]: usual, [addDays(lastMon, -7)]: usual, [addDays(lastMon, -14)]: usual } });
  const a = run(one);
  assert.notEqual(a.situation, 'recover');
  assert.equal(a.recovery.sleep, 450, 'the last week with enough nights');
  assert.equal(a.stepTarget, 11000);
  assert.equal(run(four).situation, 'recover');
});

test('M1: a health week from a month ago says nothing about now', () => {
  const f = human({ burn: 2300, ate: () => 2300, health: { [addDays(TODAY, -34)]: { sleep: 300, steps: 9000, days: { sleep: 7, steps: 7 } } } });
  assert.equal(f.recovery.sleep, null);
  assert.equal(f.stepTarget, null);
  assert.notEqual(f.situation, 'recover');
});

test('the four-week change compares two weeks of weigh-ins, and is not guessed without them', () => {
  assert.equal(human({ burn: 2300, ate: () => 2300, weighFrom: 25 }).weight.change28, null);
  const f = human({ burn: 2670, ate: () => 1900, goal: 'lose', sd: 0 });
  near(f.weight.change28, -2.8, 0.1, 'four-week change');
});

test('H3: a low burn for each kilo is normal in a heavy body, and is believed', () => {
  const f = human({ burn: 2600, ate: () => 2600, start: 150, target: 2600 });
  assert.notEqual(f.expenditure.confidence, 'low', JSON.stringify(f.expenditure));
});

test('H3: three weeks of data is at best medium; high takes four', () => {
  const at = weeks => brainFacts({ S: { bodyweight: weights(weeks * 7, 80), sex: 'male' }, doc: { days: food(weeks * 7, 2400) }, targets: { kcal: 2400 }, goal: 'maintain', today: TODAY }).expenditure.confidence;
  assert.equal(at(3), 'medium');
  assert.equal(at(4), 'high');
});

test('H3: very low days with weight falling fast are believed: more food is offered, not "log more"', () => {
  for (const goal of ['recomp', 'lose', 'maintain']) {
    const f = human({ burn: 2400, ate: () => 700, goal, target: 1900 });
    assert.ok(['losing-too-fast', 'drifting-down'].includes(f.situation), goal + ' ' + f.situation);
    assert.ok(f.moves.some(m => m.kcal > 0) && f.moves.every(m => m.kcal >= 0), JSON.stringify(f.moves));
  }
  assert.equal(human({ burn: 2400, ate: () => 2400, logged: () => 700, target: 1900 }).situation, 'need-logging', 'weight steady: food is missing');
});

test('H3: under half of a usual day is half logged, even when it is a fair amount of food', () => {
  const f = human({ burn: 3000, ate: () => 3000, target: 3000, logged: b => (b === 3 ? 1300 : 3000) });
  assert.equal(f.adherence.daysHalfLogged, 1);
  assert.equal(f.adherence.kcalAvg, 3000);
});

test('H3: weigh-ins that jump by kilos read as no trend, not as a fast loss', () => {
  const jumpy = weights(30, 80).map((e, i) => ({ ...e, w: 80 + [0, 3, -3, 2.5, -2, 1, -3.5][i % 7] }));
  const f = brainFacts({ S: { bodyweight: jumpy, sex: 'male' }, doc: { days: food(28, 2300) }, targets: { kcal: 2300 }, goal: 'lose', today: TODAY });
  assert.equal(f.situation, 'need-weigh-ins');
  assert.deepEqual(f.moves.map(m => m.kcal), [0]);
  assert.ok(f.reasons.some(r => /jump about/.test(r)));
});

test('after a break of more than four weeks the trend starts at the new weight', () => {
  const old = [{ d: '2026-08-15', w: 80 }, { d: '2026-09-12', w: 81 }];
  const after = trendSeries([...old, { d: '2026-12-26', w: 84 }, { d: '2026-12-27', w: 83 }], '2026-12-27');
  assert.equal(after['2026-12-26'], 84);
  assert.ok(Math.abs(after['2026-12-27'] - 83.9) < 1e-9);
  assert.ok(Math.abs(after['2026-09-12'] - 80.1) < 1e-9, 'exactly four weeks apart is no break');
});
