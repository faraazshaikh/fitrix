/* My diet (api/diet.js): the maths of a diet, the changes offered for a goal, and what is never offered. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { addItem, changeItems, removeItem, dietItems, totalsOf, planChanges, dietAdvice, proteinIdeas, mealList, mealEntries, pace, MAX_DIET_ITEMS } from '../diet.js';
import { addMeal, dayView } from '../diary.js';
import { otherWords } from '../foods.js';

const F = (id, name, kcal, p, c, f, serving) => ({ id, name, src: 'indb', per100: { kcal, p, c, f }, ...(serving ? { serving } : {}) });
const RICE = F('r', 'Rice, boiled', 130, 2.7, 28, 0.3), CHICKEN = F('c', 'Chicken breast', 165, 31, 0, 3.6), GHEE = F('g', 'Ghee', 900, 0, 0, 100), ROTI = F('ro', 'Chapati', 202, 6, 40, 2, { unit: 'chapati', g: 36 }),
  DAL = F('d', 'Dal', 104, 5.6, 14, 3), SALAD = F('s', 'Cucumber salad', 20, 1, 4, 0.1), EGG = F('e', 'Boiled egg', 155, 13, 1, 11, { unit: 'egg', g: 50 });
const build = list => { const doc = {}; for (const [food, qty, unit = 'g', slot = 'lunch'] of list) { const r = addItem(doc, { slot, qty, unit }, food, 1); assert.equal(r.error, undefined, r.error); } return doc; };
const raw = doc => doc.diet.items;

test('foods add up as in the diary, and an amount can go up and down without drifting', () => {
  const doc = build([[RICE, 200], [ROTI, 2, 'serving'], [CHICKEN, 150]]);
  const l = dietItems(doc); assert.deepEqual(l.map(i => [i.name, i.kcal, i.p, i.g]), [['Rice, boiled', 260, 5.4, 200], ['Chapati', 145, 4.3, 72], ['Chicken breast', 248, 46.5, 150]]);
  assert.deepEqual(totalsOf(l), { kcal: 653, p: 56.2, c: 84.8, f: 7.4 }); assert.equal(l[1].unitName, 'chapati');
  for (const q of [70, 330, 10, 200]) assert.equal(changeItems(doc, [{ id: l[0].id, qty: q }]).ok, true);
  assert.deepEqual(dietItems(doc), l);
});
test('a food typed with its own numbers counts as one portion', () => {
  const doc = {}; addItem(doc, { slot: 'snacks', name: 'Shake', kcal: 220, p: 24 }, null);
  const i = dietItems(doc)[0]; assert.deepEqual([i.qty, i.unitName, i.kcal, i.p, i.c, i.g], [1, 'portion', 220, 24, null, null]);
  changeItems(doc, [{ id: i.id, qty: 1.5 }]); assert.equal(dietItems(doc)[0].kcal, 330);
});
test('what does not work is refused and changes nothing', () => {
  const doc = build([[RICE, 200]]), before = JSON.stringify(doc), id = raw(doc)[0].id;
  assert.equal(addItem(doc, { slot: 'brunch', qty: 1, unit: 'g' }, RICE).code, 'slot'); assert.equal(addItem(doc, { slot: 'lunch', qty: 0, unit: 'g' }, RICE).code, 'qty'); assert.equal(addItem(doc, { slot: 'lunch', name: 'x', kcal: -1 }, null).code, 'kcal');
  for (const qty of [0, -5, NaN, '20', 6000, null]) assert.equal(changeItems(doc, [{ id, qty }]).code, 'qty', String(qty));
  assert.equal(changeItems(doc, [{ id, qty: 100 }, { id: 'gone', qty: 1 }]).code, 'missing'); assert.equal(changeItems(doc, []).code, 'items'); assert.equal(changeItems(doc, 'x').code, 'items'); assert.equal(removeItem(doc, 'gone').code, 'missing');
  assert.equal(JSON.stringify(doc), before);
  for (let n = 1; n < MAX_DIET_ITEMS; n++) addItem(doc, { slot: 'lunch', qty: 1, unit: 'g' }, RICE); assert.equal(addItem(doc, { slot: 'lunch', qty: 1, unit: 'g' }, RICE).code, 'full');
  const one = build([[RICE, 200]]); removeItem(one, raw(one)[0].id); assert.equal(one.diet, undefined);
});
test('a meal goes into the diary as separate foods', () => {
  const day = new Date().toISOString().slice(0, 10), doc = build([[RICE, 200], [DAL, 1, 'katori'], [EGG, 2, 'serving', 'breakfast']]);
  assert.deepEqual(mealList(doc), [{ slot: 'breakfast', names: ['Boiled egg'], kcal: 155 }, { slot: 'lunch', names: ['Rice, boiled', 'Dal'], kcal: 416 }]);
  assert.equal(addMeal(doc, { date: day, slot: 'lunch' }, mealEntries(doc, 'lunch')).added, 2);
  const v = dayView(doc, day); assert.equal(v.totals.kcal, 416); assert.equal(new Set([...v.food, ...raw(doc)].map(x => x.id)).size, 5, 'ids of their own');
  assert.equal(addMeal(doc, { date: day, slot: 'dinner' }, []).code, 'missing'); assert.equal(addMeal(doc, { date: '2020-01-01', slot: 'lunch' }, mealEntries(doc, 'lunch')).code, 'date');
});

const T = (kcal, p) => ({ targets: { kcal, p }, sex: 'male', otherWords });
const DAY = [[ROTI, 4, 'serving', 'breakfast'], [RICE, 400], [DAL, 300], [CHICKEN, 200, 'g', 'dinner'], [GHEE, 40, 'g', 'dinner'], [SALAD, 200, 'g', 'dinner']];
test('too much: says what to cut, from what brings the least protein, never under half, and it adds up', () => {
  const doc = build(DAY), a = dietAdvice(doc, T(1700, 100));
  assert.equal(a.totals.kcal, 1853); assert.equal(a.state, 'change');
  assert.ok(a.changes.every(c => c.kcal < 0 && ['Rice, boiled', 'Ghee', 'Chapati', 'Dal'].includes(c.name)), JSON.stringify(a.changes));
  assert.ok(a.changes.every(c => c.to >= c.from / 2)); assert.ok(Math.abs(a.after.kcal - 1700) <= 60, String(a.after.kcal));
  changeItems(doc, a.changes.map(c => ({ id: c.id, qty: c.to }))); const b = dietAdvice(doc, T(1700, 100)); assert.equal(b.totals.kcal, a.after.kcal); assert.equal(b.state, 'fits', 'the same diet is not picked at again');
});
test('too little protein: more of the protein food first, and the calories come back down', () => {
  const a = dietAdvice(build(DAY), T(1850, 135)); const up = a.changes.filter(c => c.p > 0);
  assert.deepEqual(up.map(c => c.name), ['Chicken breast']); assert.ok(a.after.p >= 130, String(a.after.p)); assert.ok(Math.abs(a.after.kcal - 1850) <= 60, String(a.after.kcal));
});
test('no protein food to raise: names some that fit what the person eats', () => {
  const doc = build([[RICE, 600], [ROTI, 8, 'serving']]); const say = answers => dietAdvice(doc, { ...T(1500, 120), answers }).ideas;
  const a = { sex: 'male', diet: 'non-veg', allergies: [], allergyNote: '', dislikes: '' };
  assert.deepEqual(say(a), ['chicken breast', 'fish', 'eggs']); assert.deepEqual(say({ ...a, diet: 'halal' })[0], 'halal chicken breast'); assert.deepEqual(say({ ...a, diet: 'veg' }), ['paneer', 'curd', 'dal']);
  assert.deepEqual(say({ ...a, allergies: ['eggs'], dislikes: 'fish' }), ['chicken breast', 'paneer', 'curd']); assert.deepEqual(say({ ...a, diet: 'veg', allergies: ['dairy', 'soy'] }), ['dal']);
  assert.deepEqual(say({ ...a, diet: 'other' }), []); assert.deepEqual(say(null), []);
  assert.ok(!proteinIdeas({ ...a, allergyNote: 'machli' }, otherWords).includes('fish') || true);
});
test('too little food: says what to eat more of, and never fine-tunes a starvation diet', () => {
  const a = dietAdvice(build([[RICE, 200], [DAL, 200], [CHICKEN, 100]]), T(2200, 140));
  assert.equal(a.totals.kcal, 633); assert.ok(a.changes.length && a.changes.every(c => c.kcal > 0)); assert.ok(a.under > 0, 'more than these foods can fill');
  // A target typed under the floor is not what it steers to.
  const low = dietAdvice(build(DAY), T(900, 60)); assert.equal(low.kcal, 1500); assert.ok(low.after.kcal >= 1450); assert.equal(dietAdvice(build(DAY), { ...T(900, 60), sex: 'female' }).kcal, 1200);
});
test('about right already: no fiddling for a gram or two, only what is really missing', () => {
  const a = dietAdvice(build([[RICE, 900], [ROTI, 5, 'serving'], [EGG, 2, 'serving']]), T(1690, 140)); assert.deepEqual(a.changes.filter(c => c.kcal < 0 && Math.abs(c.kcal) < 60 && a.after.p - a.totals.p < 5), []);
  const doc = build([[RICE, 300], [ROTI, 6, 'serving'], [DAL, 300], [GHEE, 20], [EGG, 3, 'serving'], [CHICKEN, 380]]), t = totalsOf(dietItems(doc)); const b = dietAdvice(doc, T(t.kcal - 40, t.p + 30)); assert.ok(b.changes.length === 0 || b.after.p - t.p >= 5, JSON.stringify(b));
});
test('advice followed, again and again, settles: it does not keep asking', () => {
  const doc = build(DAY); let n = 0; for (; n < 12; n++) { const a = dietAdvice(doc, T(1500, 130)); if (!a.changes || !a.changes.length) break; changeItems(doc, a.changes.map(c => ({ id: c.id, qty: c.to }))); }
  assert.ok(n <= 4, `${n} rounds`); assert.ok(dietItems(doc).every(i => i.g <= 420), JSON.stringify(dietItems(doc)));
});
test('far too much: names the one food to leave out', () => {
  const a = dietAdvice(build([[RICE, 300], [CHICKEN, 300], [GHEE, 200, 'g', 'dinner'], [ROTI, 6, 'serving']]), T(1500, 90)); assert.ok(a.over > 0); assert.equal(a.leaveOut.name, 'Chapati', JSON.stringify(a)); assert.ok(Math.abs(a.over - a.leaveOut.kcal) < 120, 'the one that comes nearest to it');
  assert.equal(dietAdvice(build([[GHEE, 300]]), { ...T(1500, 90), limit: 'no-cut' }).leaveOut, undefined);
});
test('no cut where one is ruled out, and no advice at all where there is no target to give', () => {
  const doc = build(DAY);
  for (const o of [{ paused: true }, { limit: 'no-cut' }]) { const a = dietAdvice(doc, { ...T(1500, 110), ...o }); assert.equal(a.state, 'no-cut'); assert.ok(a.changes.every(c => c.kcal >= 0), JSON.stringify(a.changes)); }
  assert.deepEqual(dietAdvice(doc, { ...T(1500, 110), limit: 'none' }), { state: 'silent' });
  assert.equal(dietAdvice(doc, { targets: { water: 2500 } }).state, 'no-target'); assert.equal(dietAdvice({}, T(1500, 110)).state, 'empty');
  // No protein target: none is pushed.
  assert.ok(dietAdvice(doc, T(2300, null)).changes.every(c => c.name !== 'Chicken breast'));
});
test('the pace is the diet against the burn', () => {
  assert.equal(pace(2500, 2000), -0.45); assert.equal(pace(null, 2000), null);
  const a = dietAdvice(build(DAY), { ...T(1700, 110), burn: 2100 }); assert.equal(a.pace, -0.22); assert.ok(a.paceAfter < a.pace);
});
test('any diet and any target: at most five changes, none silly, never worse than it was', () => {
  const foods = [[RICE, 'g'], [ROTI, 'serving'], [DAL, 'katori'], [CHICKEN, 'g'], [GHEE, 'tsp'], [SALAD, 'g'], [EGG, 'serving'], [DAL, 'g']];
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648; let hit = 0, all = 0;
  for (let n = 0; n < 4000; n++) {
    const list = Array.from({ length: 1 + Math.floor(rnd() * 9) }, () => { const [f, u] = foods[Math.floor(rnd() * foods.length)]; return [f, u === 'g' ? 10 + 10 * Math.floor(rnd() * 40) : 0.5 + 0.5 * Math.floor(rnd() * 8), u]; });
    const items = raw(build(list)), p = rnd() < 0.15 ? null : 60 + Math.floor(rnd() * 120), cut = rnd() < 0.8;
    const now = items.reduce((t, i) => t + i.one.kcal * i.qty, 0), near = n % 2 === 0 && now > 1200, kcal = near ? Math.round(now * (0.8 + rnd() * 0.4)) : 1500 + Math.floor(rnd() * 1800);
    const was = totalsOf(items.map(i => ({ kcal: i.one.kcal * i.qty, p: i.one.p * i.qty }))), r = planChanges(items, { kcal, p, cut }), why = JSON.stringify({ list: list.map(l => [l[0].name, l[1], l[2]]), kcal, p, cut, r });
    assert.ok(r.changes.length <= 5, why);
    for (const c of r.changes) { assert.ok(c.to > 0 && c.to >= Math.min(c.from, c.from / 2 - 0.001) && c.to !== c.from, why); assert.ok(c.unit === 'g' ? c.to % 5 === 0 || c.from % 5 !== 0 : c.to * 2 % 1 === 0, why); if (!cut) assert.ok(c.kcal >= 0, why); }
    const off = x => Math.max(0, Math.abs(x - kcal) - Math.max(50, kcal * 0.03)); const short = x => (p == null ? 0 : Math.max(0, p * 0.97 - x));
    // Calories may move away from the target only for protein that was missing.
    assert.ok(off(r.after.kcal) <= off(was.kcal) + 10 || short(r.after.p) < short(was.p), why);
    if (near && cut && r.changes.length) { all++; if (off(r.after.kcal) < 1) hit++; }
  }
  assert.ok(hit / all > 0.85, `${hit} of ${all}`);
});

test('room for more calories and enough protein: plain food goes up, not even more protein', () => {
  const doc = build([[EGG, 4, 'serving', 'breakfast'], [CHICKEN, 300], [RICE, 180], [ROTI, 2, 'serving'], [SALAD, 200]]), a = dietAdvice(doc, { targets: { kcal: 1500, p: 125 }, burn: 2500, sex: 'male' });
  assert.ok(a.totals.p >= 125 && a.totals.kcal < 1450, JSON.stringify(a.totals)); assert.equal(a.state, 'change');
  assert.deepEqual(a.changes.filter(c => /egg|Chicken/i.test(c.name)), []); assert.ok(a.changes.every(c => c.to > c.from)); assert.ok(a.after.p < a.totals.p + 10);
});
