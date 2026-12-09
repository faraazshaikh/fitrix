/* The nutrition module on its own: the maths and its safety limits, what a plan may hold, ticking,
   adherence, and the hand copy of body-calc.js staying equal to the original. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  targetsFor, cleanInputs, cleanPlan, setNutrition, getNutrition, removeNutrition, tickMeal, ticksFor,
  adherence, dropNutrition, restingEnergy, statusesFor, FLOOR_KCAL, MAX_MEALS, MAX_ITEMS, KEEP_DAYS,
} from '../nutrition.js';
import { bmrResult } from '../../frontend/src/lib/body-calc.js';

const NOW = Date.parse('2026-11-19T12:00:00Z');
const DAY = 86400000;
const man = (over = {}) => ({ sex: 'male', age: 30, heightCm: 180, weightKg: 80, activity: 'moderate', goal: 'maintain', ...over });
const meals = () => [{ name: 'Breakfast', items: ['3 eggs', 'toast'], kcal: 500 }, { name: 'Lunch', items: ['chicken and rice'] }];
const plan = (over = {}) => ({ inputs: man(), note: 'No nuts', meals: meals(), ...over });

test('the hand copy of body-calc.js gives the same resting energy and daily total', () => {
  for (const sex of ['male', 'female']) for (const age of [18, 33, 60]) for (const weightKg of [45, 80, 140]) for (const heightCm of [150, 178, 200]) {
    for (const fatPct of [null, 12, 30]) for (const activity of ['none', 'light', 'moderate', 'high', 'extreme']) {
      const ref = bmrResult({ sex, age, weightKg, heightCm, fatPct, activity });
      const mine = restingEnergy({ sex, age, weightKg, heightCm, fatPct });
      assert.equal(Math.round(mine.bmr), ref.bmr);
      assert.equal(mine.formula, ref.formula);
      const t = targetsFor({ sex, age, weightKg, heightCm, activity, goal: 'maintain', ...(fatPct ? { bodyFat: fatPct } : {}) });
      if (!t.error) assert.ok(Math.abs(t.basis.tdee - ref.daily) <= 1, 'same daily total');
    }
  }
});

test('a maintenance target is the daily total, rounded to 10', () => {
  const t = targetsFor(man());
  assert.equal(t.targets.kcal, Math.round(bmrResult(man()).daily / 10) * 10);
  assert.equal(t.basis.adjust, 0);
  assert.ok(t.targets.protein > 100 && t.targets.carbs > 100 && t.targets.fat > 50);
});

test('lose and gain move the calories by the chosen amount, inside their ranges', () => {
  const base = targetsFor(man()).targets.kcal;
  assert.equal(targetsFor(man({ goal: 'lose' })).targets.kcal, Math.round((base - 400) / 10) * 10);
  assert.equal(targetsFor(man({ goal: 'lose', adjust: -300 })).basis.adjust, -300);
  assert.equal(targetsFor(man({ goal: 'gain' })).basis.adjust, 300);
  for (const bad of [-200, -600, 0, 100, 1.5, 'x']) assert.equal(targetsFor(man({ goal: 'lose', adjust: bad })).code, 'adjust');
  for (const bad of [200, 600, -300]) assert.equal(targetsFor(man({ goal: 'gain', adjust: bad })).code, 'adjust');
  assert.equal(targetsFor(man({ goal: 'maintain', adjust: 100 })).code, 'adjust');
});

test('a deficit that lands under the floor is refused, not quietly raised', () => {
  const small = { sex: 'female', age: 60, heightCm: 150, weightKg: 45, activity: 'none', goal: 'lose' };
  const r = targetsFor(small);
  assert.equal(r.code, 'kcal-floor');
  assert.match(r.error, new RegExp(String(FLOOR_KCAL.female)));
  assert.equal(targetsFor({ ...small, goal: 'maintain' }).error, undefined);   // the same person at maintenance is not on a diet
  assert.ok(targetsFor({ ...small, goal: 'maintain' }).targets.kcal < FLOOR_KCAL.female);
});

test('a loss faster than 1% of body weight a week is refused', () => {
  // 500 kcal a day is 0.45 kg a week: over 1% of a 40 kg person.
  const t = targetsFor({ sex: 'male', age: 30, heightCm: 190, weightKg: 40, activity: 'extreme', goal: 'lose', adjust: -500 });
  assert.equal(t.code, 'loss-rate');
  assert.equal(targetsFor(man({ goal: 'lose', adjust: -500 })).error, undefined);
});

test('inputs are checked one by one', () => {
  const cases = [
    [{ sex: 'x' }, 'sex'], [{ age: 17 }, 'age'], [{ age: 101 }, 'age'], [{ age: '30' }, 'age'],
    [{ heightCm: 100 }, 'height'], [{ heightCm: 250 }, 'height'], [{ weightKg: 20 }, 'weight'], [{ weightKg: 300 }, 'weight'],
    [{ activity: 'sleepy' }, 'activity'], [{ goal: 'bulk' }, 'goal'], [{ bodyFat: 2 }, 'body-fat'], [{ bodyFat: 70 }, 'body-fat'],
  ];
  for (const [over, code] of cases) assert.equal(cleanInputs(man(over)).code, code, JSON.stringify(over));
  assert.equal(cleanInputs(null).code, 'inputs');
  assert.equal(cleanInputs([]).code, 'inputs');
  assert.equal(cleanInputs(man({ bodyFat: 18 })).bodyFat, 18);
  assert.equal(cleanInputs(man({ bodyFat: '' })).bodyFat, undefined);
});

test('a body fat figure switches to the lean-mass formula', () => {
  assert.equal(targetsFor(man({ bodyFat: 15 })).basis.formula, 'katch-mcardle');
  assert.equal(targetsFor(man()).basis.formula, 'mifflin-st-jeor');
});

test('carbs never go negative for a heavy person at a low target', () => {
  const t = targetsFor({ sex: 'female', age: 50, heightCm: 160, weightKg: 200, activity: 'none', goal: 'maintain' });
  assert.ok(t.targets.carbs >= 0);
  assert.ok(t.targets.protein * 4 <= t.targets.kcal * 0.35 + 4);
});

test('a plan keeps only what it should: client targets and extra fields are ignored', () => {
  const p = cleanPlan({ ...plan(), targets: { kcal: 99999 }, trainerId: 'evil', by: 'evil', v: 9, extra: 1 });
  assert.equal(p.targets.kcal, targetsFor(man()).targets.kcal);
  assert.deepEqual(Object.keys(p).sort(), ['basis', 'inputs', 'meals', 'note', 'targets']);
  assert.equal(p.note, 'No nuts');
});

test('meals: counts, lengths, times and ids are limited', () => {
  assert.equal(cleanPlan(plan({ meals: [] })).code, 'meals');
  assert.equal(cleanPlan(plan({ meals: undefined })).code, 'meals');
  assert.equal(cleanPlan(plan({ meals: Array.from({ length: MAX_MEALS + 1 }, (_, i) => ({ name: 'm' + i, items: ['x'] })) })).code, 'meals');
  assert.equal(cleanPlan(plan({ meals: [{ name: '', items: ['x'] }] })).code, 'meals');
  assert.equal(cleanPlan(plan({ meals: [{ name: 'a', items: [] }] })).code, 'meals');
  assert.equal(cleanPlan(plan({ meals: [{ name: 'a', items: ['x'], id: 'same' }, { name: 'b', items: ['y'], id: 'same' }] })).code, 'meals');
  const long = cleanPlan(plan({ note: 'n'.repeat(5000), meals: [{ name: 'N'.repeat(500), items: Array.from({ length: 50 }, () => 'i'.repeat(500)), time: '25:99', kcal: -5, protein: 9999 }] }));
  assert.equal(long.note.length, 600);
  assert.equal(long.meals[0].name.length, 40);
  assert.equal(long.meals[0].items.length, MAX_ITEMS);
  assert.equal(long.meals[0].items[0].length, 120);
  assert.equal(long.meals[0].time, undefined);
  assert.equal(long.meals[0].kcal, undefined);
  assert.equal(long.meals[0].protein, undefined);
  assert.equal(cleanPlan(plan({ meals: [{ name: 'a', items: ['x'], time: '07:30', kcal: 400.4, protein: 30 }] })).meals[0].time, '07:30');
  assert.equal(cleanPlan('nope').code, 'plan');
});

test('setting a plan replaces the old one and counts versions', () => {
  const db = {};
  const a = setNutrition(db, 'u1', 'Coach', plan(), NOW);
  assert.equal(a.v, 1);
  assert.equal(a.by, 'Coach');
  const b = setNutrition(db, 'u1', 'Coach', plan({ note: 'v2' }), NOW + DAY);
  assert.equal(b.v, 2);
  assert.equal(b.createdAt, a.createdAt);
  assert.equal(getNutrition(db, 'u1').note, 'v2');
  assert.equal(setNutrition(db, 'u1', 'Coach', plan({ meals: [] }), NOW).code, 'meals');
  assert.equal(getNutrition(db, 'u1').note, 'v2', 'a refused plan leaves the old one');
  assert.equal(removeNutrition(db, 'u1'), true);
  assert.equal(removeNutrition(db, 'u1'), false);
  assert.equal(db.nutrition, undefined);
});

test('ticking: own plan, the right window, a real meal, and it can be undone', () => {
  const db = {};
  assert.equal(tickMeal(db, 'u1', { date: '2026-11-19', mealId: 'x', eaten: true }, NOW).code, 'no-plan');
  const p = setNutrition(db, 'u1', 'Coach', plan(), NOW);
  const [m1, m2] = p.meals.map(m => m.id);
  assert.equal(tickMeal(db, 'u1', { date: '2026-11-19', mealId: m1, eaten: true }, NOW).ok, true);
  assert.equal(tickMeal(db, 'u1', { date: '2026-11-19', mealId: m1, eaten: true }, NOW).ok, true, 'idempotent');
  assert.deepEqual(ticksFor(db, 'u1', NOW)['2026-11-19'], [m1]);
  tickMeal(db, 'u1', { date: '2026-11-19', mealId: m2, eaten: true }, NOW);
  assert.equal(ticksFor(db, 'u1', NOW)['2026-11-19'].length, 2);
  tickMeal(db, 'u1', { date: '2026-11-19', mealId: m1, eaten: false }, NOW);
  tickMeal(db, 'u1', { date: '2026-11-19', mealId: m2, eaten: false }, NOW);
  assert.equal(db.nutritionLog, undefined, 'an empty log is not kept');
  const bad = [
    [{ date: '2026-11-21', mealId: m1, eaten: true }, 'date'],     // two days ahead
    [{ date: '2026-11-12', mealId: m1, eaten: true }, 'date'],     // 7 days back is too old
    [{ date: '19/11/2026', mealId: m1, eaten: true }, 'date'],
    [{ date: '2026-02-31', mealId: m1, eaten: true }, 'date'],
    [{ date: '2026-11-19', mealId: 'nope', eaten: true }, 'meal'],
    [{ date: '2026-11-19', mealId: m1, eaten: 'yes' }, 'eaten'],
  ];
  for (const [body, code] of bad) assert.equal(tickMeal(db, 'u1', body, NOW).code, code, JSON.stringify(body));
  assert.equal(tickMeal(db, 'u1', { date: '2026-11-13', mealId: m1, eaten: true }, NOW).ok, true, 'six days back is allowed');
  assert.equal(tickMeal(db, 'u1', { date: '2026-11-20', mealId: m1, eaten: true }, NOW).ok, true, 'a phone east of Greenwich may already be on tomorrow');
});

test('ticks older than the keep window are dropped', () => {
  const db = { nutrition: { u1: { meals: [{ id: 'm1' }], updatedAt: '2026-01-01T00:00:00.000Z' } }, nutritionLog: { u1: { '2026-01-01': ['m1'] } } };
  tickMeal(db, 'u1', { date: '2026-11-19', mealId: 'm1', eaten: true }, NOW);
  assert.deepEqual(Object.keys(db.nutritionLog.u1), ['2026-11-19']);
  assert.ok(KEEP_DAYS < 365);
});

test('adherence counts only the days since the plan was last updated', () => {
  const db = {};
  const p = setNutrition(db, 'u1', 'Coach', plan(), NOW - 2 * DAY);   // 3 days so far: today and the two before
  const [m1, m2] = p.meals.map(m => m.id);
  assert.equal(adherence(db, 'nobody', NOW), null);
  assert.equal(adherence(db, 'u1', NOW).planned, 6);
  tickMeal(db, 'u1', { date: '2026-11-19', mealId: m1, eaten: true }, NOW);
  tickMeal(db, 'u1', { date: '2026-11-19', mealId: m2, eaten: true }, NOW);
  tickMeal(db, 'u1', { date: '2026-11-18', mealId: m1, eaten: true }, NOW);
  const a = adherence(db, 'u1', NOW);
  assert.deepEqual([a.eaten, a.planned, a.percent], [3, 6, 50]);
});

test('deleting a profile removes its plan and its ticks, and only its own', () => {
  const db = {};
  const p = setNutrition(db, 'u1', 'Coach', plan(), NOW);
  setNutrition(db, 'u2', 'Coach', plan(), NOW);
  tickMeal(db, 'u1', { date: '2026-11-19', mealId: p.meals[0].id, eaten: true }, NOW);
  dropNutrition(db, 'u1');
  assert.equal(getNutrition(db, 'u1'), null);
  assert.equal(db.nutritionLog, undefined);
  assert.ok(getNutrition(db, 'u2'));
});

test('a meal can be ate, swapped or skipped; swapped and skipped are not eaten, and clearing works', () => {
  const db = {};
  setNutrition(db, 'u1', 'Coach', plan(), NOW);
  const [m1, m2] = getNutrition(db, 'u1').meals;
  const day = '2026-11-19';
  let r = tickMeal(db, 'u1', { date: day, mealId: m1.id, status: 'swap' }, NOW);
  assert.deepEqual(r.ticks, {});
  assert.deepEqual(r.statuses, { [day]: { [m1.id]: 'swap' } });
  r = tickMeal(db, 'u1', { date: day, mealId: m2.id, status: 'skip' }, NOW);
  assert.deepEqual(statusesFor(db, 'u1', NOW)[day], { [m1.id]: 'swap', [m2.id]: 'skip' });
  const a = adherence(db, 'u1', NOW);
  assert.equal(a.eaten, 0);
  assert.equal(a.swapped, 1);
  assert.equal(a.skipped, 1);
  r = tickMeal(db, 'u1', { date: day, mealId: m1.id, status: 'ate' }, NOW);
  assert.deepEqual(r.ticks[day], [m1.id]);
  assert.deepEqual(r.statuses[day], { [m2.id]: 'skip' });
  r = tickMeal(db, 'u1', { date: day, mealId: m2.id, status: null }, NOW);
  assert.deepEqual(r.statuses, {});
  assert.equal(tickMeal(db, 'u1', { date: day, mealId: m2.id, status: 'maybe' }, NOW).code, 'status');
  dropNutrition(db, 'u1');
  assert.equal(db.nutritionStatus, undefined);
});
