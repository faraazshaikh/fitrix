// "My diet": what someone eats on a normal day, written down by themselves, and what to cut or add for
// their goal. Kept in their own diary file as `diet`, so it is backed up, reset and deleted with it, and no
// partner or trainer is handed it. Pure functions (test/diet.test.js); the food itself comes from foods.js.
//
// The advice is arithmetic, never an AI: the diet's own numbers against the person's own targets, turned
// into a few changes to foods already in it. What it never does: suggest eating under the calorie floor,
// suggest a cut where the setup or a talk with Coach rules one out, or say anything to someone it gives no
// target to.
import { SLOTS, makeEntry } from './diary.js';
import { allergensOf, checkable, typedAllergens } from './allergens.js';
import { FLOOR_KCAL } from './nutrition.js';

export const MAX_DIET_ITEMS = 40;
const KCAL_PER_KG = 7700;
const num = v => (Number.isFinite(v) ? v : 0);
const r1 = v => (v == null ? null : Math.round(v * 10) / 10);
const byWeight = u => u === 'g' || u === 'ml';

const itemsOf = doc => (doc && doc.diet && Array.isArray(doc.diet.items) ? doc.diet.items : []);
/** An item as it is shown: its numbers for the amount in the diet. */
const shown = (it, qty = it.qty) => ({
  id: it.id, slot: it.slot, name: it.name, ...(it.ref ? { ref: it.ref } : {}), src: it.src, qty, unit: it.unit, ...(it.unitName ? { unitName: it.unitName } : {}),
  g: it.one.g == null ? null : r1(it.one.g * qty), kcal: Math.round(it.one.kcal * qty), p: it.one.p == null ? null : r1(it.one.p * qty), c: it.one.c == null ? null : r1(it.one.c * qty), f: it.one.f == null ? null : r1(it.one.f * qty),
});

export function dietItems(doc) { return itemsOf(doc).map(i => shown(i)); }
export function totalsOf(items) {
  const sum = k => items.reduce((t, i) => t + num(i[k]), 0);
  return { kcal: Math.round(sum('kcal')), p: r1(sum('p')), c: r1(sum('c')), f: r1(sum('f')) };
}

/** Puts a food in the diet. `food` as in diary.js addFood; null for one typed with its own numbers. */
export function addItem(doc, input, food, now = Date.now()) {
  const slot = SLOTS.includes(input && input.slot) ? input.slot : null;
  if (!slot) return { error: 'meal must be breakfast, lunch, snacks or dinner', code: 'slot' };
  const items = itemsOf(doc);
  if (items.length >= MAX_DIET_ITEMS) return { error: `a diet can have up to ${MAX_DIET_ITEMS} foods`, code: 'full' };
  const r = makeEntry(input, food, now);
  if (r.error) return r;
  const e = r.entry, q = food ? e.qty : 1;
  // Per one of its unit, unrounded, so changing the amount back and forth never drifts.
  const per = k => (food ? (food.per100[k] == null ? null : food.per100[k] * (e.g / q) / 100) : e[k]);
  const it = { id: e.id, slot, name: e.name, ...(food ? { ref: e.ref } : {}), src: e.src, qty: q, unit: food ? e.unit : 'serving', ...(food ? (e.unitName ? { unitName: e.unitName } : {}) : { unitName: 'portion' }), one: { g: food ? e.g / q : null, kcal: num(per('kcal')), p: per('p'), c: per('c'), f: per('f') } };
  doc.diet = { items: [...items, it], updatedAt: new Date(now).toISOString() };
  return { ok: true, item: shown(it) };
}

const okQty = (it, q) => typeof q === 'number' && Number.isFinite(q) && q > 0 && q <= (byWeight(it.unit) ? 5000 : 100);
/** Changes amounts: [{ id, qty }]. All of them or none. */
export function changeItems(doc, list, now = Date.now()) {
  if (!Array.isArray(list) || !list.length || list.length > MAX_DIET_ITEMS) return { error: 'nothing to change', code: 'items' };
  const items = itemsOf(doc), next = new Map();
  for (const c of list) {
    const it = items.find(i => i.id === (c && c.id));
    if (!it) return { error: 'that food is not in your diet any more', code: 'missing' };
    if (!okQty(it, c.qty)) return { error: 'that amount does not work for this food', code: 'qty' };
    next.set(it.id, Math.round(c.qty * 100) / 100);
  }
  doc.diet = { items: items.map(i => (next.has(i.id) ? { ...i, qty: next.get(i.id) } : i)), updatedAt: new Date(now).toISOString() };
  return { ok: true };
}
export function removeItem(doc, id, now = Date.now()) {
  const items = itemsOf(doc), left = items.filter(i => i.id !== id);
  if (left.length === items.length) return { error: 'that food is not in your diet any more', code: 'missing' };
  if (left.length) doc.diet = { items: left, updatedAt: new Date(now).toISOString() }; else delete doc.diet;
  return { ok: true };
}
/** A meal of the diet, as entries for the day's diary. */
export const mealEntries = (doc, slot) => dietItems(doc).filter(i => i.slot === slot);
/** The meals of the diet in a few words each, for the panel that adds food. */
export const mealList = doc => SLOTS.map(slot => { const l = mealEntries(doc, slot); return { slot, names: l.map(i => i.name), kcal: totalsOf(l).kcal }; }).filter(m => m.names.length);

// ── What to cut or add
const stepOf = it => (byWeight(it.unit) ? (it.qty <= 30 ? 5 : 10) : 0.5);
const density = it => (it.one.kcal > 0 && it.one.p != null ? Math.min(1, it.one.p * 4 / it.one.kcal) : 0);   // share of its calories from protein
const isLight = it => it.one.g > 0 && it.one.kcal / it.one.g < 0.6;   // vegetables, salad, most fruit: nothing to gain by cutting
const PROTEIN_FOOD = 0.25;
const MAX_CHANGED = 5;

/**
 * A few changes that bring the diet to `kcal` and `p` (null: no protein target, and none is pushed). Protein
 * first, from the protein foods already in it; then calories, from what brings the least protein, never
 * under half of what someone eats now. Returns { changes: [{ id, name, slot, unit, unitName, from, to, kcal,
 * p }], after: totals, leaveOut, over, under, proteinShort }, the last three being what is left.
 */
export function planChanges(items, { kcal, p = null, cut = true }) {
  const qty = new Map(items.map(i => [i.id, i.qty]));
  const q = i => qty.get(i.id), total = k => items.reduce((t, i) => t + num(i.one[k]) * q(i), 0);
  const tol = Math.max(50, kcal * 0.03), wantP = p == null ? 0 : p * 0.97;
  const changed = () => items.filter(i => q(i) !== i.qty);
  // Half as much again at most, and no plate over 400 g of one food because of this advice.
  const max = i => {
    const s = stepOf(i), m = byWeight(i.unit) ? Math.min(Math.round(i.qty * 1.5 / s) * s, i.qty + 150) : Math.max(i.qty + 1, Math.round(i.qty * 1.5 / s) * s);
    return i.one.g > 0 ? Math.max(i.qty, Math.min(m, Math.floor(400 / i.one.g / s) * s)) : m;
  };
  const min = i => { const s = stepOf(i); return Math.max(s, Math.ceil(i.qty / 2 / s) * s); };
  const move = (i, dir) => qty.set(i.id, Math.round((q(i) + dir * stepOf(i)) * 100) / 100);
  const mayTouch = i => q(i) !== i.qty || changed().length < MAX_CHANGED;
  const up = (pick, need) => { for (let n = 0; n < 200 && need(); n++) { const i = pick(); if (!i) return; move(i, 1); } };
  const best = (l, score) => l.reduce((a, b) => (a && score(a) >= score(b) ? a : b), null);
  for (let round = 0; round < 6; round++) {
    // One protein food at a time, and at most three: fewer changes are easier to keep.
    const proteins = () => items.filter(i => density(i) >= PROTEIN_FOOD && q(i) >= i.qty && q(i) + stepOf(i) <= max(i) && mayTouch(i) && (q(i) > i.qty || items.filter(x => density(x) >= PROTEIN_FOOD && q(x) > x.qty).length < 3));
    if (p != null) up(() => best(proteins(), i => (q(i) > i.qty ? 10 : 0) + density(i)), () => total('p') < wantP);
    if (cut) {
      for (let n = 0; n < 300 && total('kcal') > kcal + Math.min(tol, 50); n++) {
        const spare = p == null || total('p') > p * 1.15;
        const l = items.filter(i => q(i) <= i.qty && q(i) - stepOf(i) >= min(i) && !isLight(i) && i.one.kcal * stepOf(i) >= 3 && mayTouch(i) && (density(i) < PROTEIN_FOOD || (p != null && spare)));
        const i = best(l, x => (q(x) < x.qty ? 1e6 : 0) + x.one.kcal * x.qty * Math.max(0.05, 1 - 4 * density(x)));   // a samosa or the ghee before the chapati
        if (!i) break;
        move(i, -1);
      }
    }
    // Still well short of protein: the room is for a protein food (proteinIdeas), not for more rice.
    if (p != null && total('p') < p * 0.92) continue;
    // Enough protein: what is missing now is plain food, not a sixth egg.
    up(() => best(items.filter(i => q(i) >= i.qty && q(i) + stepOf(i) <= max(i) && mayTouch(i) && !isLight(i) && total('kcal') + i.one.kcal * stepOf(i) <= kcal + tol && density(i) < (p == null ? 0.2 : PROTEIN_FOOD)),
      x => (q(x) > x.qty ? 1e6 : 0) + x.one.kcal * x.qty * (density(x) >= 0.08 || p == null ? 1 : 0.2)), () => total('kcal') < kcal - tol);
  }
  // Not worth asking of anyone: a diet that is about right on calories, for a gram or two of protein.
  const was = totalsOf(items.map(i => shown(i)));
  if (Math.abs(was.kcal - kcal) <= tol && total('p') - was.p < 5) for (const i of items) qty.set(i.id, i.qty);
  const after = totalsOf(items.map(i => shown(i, q(i))));
  // Half of everything was not enough: the one food whose leaving out comes nearest to what is still too much.
  const left = after.kcal > kcal + tol ? after.kcal - kcal : 0, out = cut && left && best(items.filter(i => density(i) < PROTEIN_FOOD && !isLight(i) && i.one.kcal * q(i) >= left * 0.4), i => -Math.abs(i.one.kcal * q(i) - left));
  return {
    changes: changed().map(i => { const a = shown(i), b = shown(i, q(i)); return { id: i.id, name: i.name, slot: i.slot, unit: i.unit, ...(i.unitName ? { unitName: i.unitName } : {}), from: i.qty, to: q(i), kcal: b.kcal - a.kcal, p: a.p == null ? null : r1(b.p - a.p) }; }).sort((a, b) => a.kcal - b.kcal),
    ...(out ? { leaveOut: { name: out.name, kcal: Math.round(out.one.kcal * q(out)) } } : {}),
    after, over: after.kcal > kcal + tol ? after.kcal - Math.round(kcal) : 0, under: after.kcal < kcal - tol ? Math.round(kcal) - after.kcal : 0,
    proteinShort: p != null && after.p < p * 0.92 ? Math.round(p - after.p) : 0,
  };
}

// Foods to name when the diet has too little protein in it to raise: [name, who does not eat it].
const PROTEIN_IDEAS = [['chicken breast', ['veg', 'eggs', 'jain']], ['fish', ['veg', 'eggs', 'jain']], ['eggs', ['veg', 'jain']], ['paneer', []], ['curd', []], ['dal', []], ['tofu', []], ['soya chunks', []]];
export function proteinIdeas(a, otherWords) {
  const diet = a && a.diet;
  if (!diet || diet === 'other') return [];   // only the person knows what they leave out
  const mine = checkable(a.allergies), no = [...typedAllergens(a.allergyNote, otherWords), ...typedAllergens(a.dislikes, otherWords)];
  return PROTEIN_IDEAS.filter(([n, not]) => !not.includes(diet) && !allergensOf(n).some(x => mine.includes(x)) && !no.some(t => t.test(n))).slice(0, 3).map(([n]) => (n === 'chicken breast' && diet === 'halal' ? 'halal chicken breast' : n));
}

/** Kg a week, up or down, from eating `kcal` while burning `burn`. */
export const pace = (burn, kcal) => (burn > 0 ? Math.round((kcal - burn) * 7 / KCAL_PER_KG * 100) / 100 : null);

/**
 * The verdict on a diet: { state, totals, kcal, p, changes, after, over, under, proteinShort, ideas, pace,
 * paceAfter, unknownProtein, tooLittle }. `state`: 'empty', 'silent' (no target and no advice, for a reason of health),
 * 'no-target', 'fits', 'change' (there are changes to make), 'over' or 'under' (off, with nothing here to
 * change for it), 'no-cut' (over, but no cut is offered now) or 'more-protein'.
 */
export function dietAdvice(doc, { targets = null, burn = null, sex = null, limit = null, paused = false, answers = null, otherWords } = {}) {
  const items = itemsOf(doc);
  if (!items.length) return { state: 'empty' };
  if (limit === 'none') return { state: 'silent' };
  const totals = totalsOf(items.map(i => shown(i)));
  if (!targets || !(targets.kcal > 0)) return { state: 'no-target', totals };
  // Never under the floor, whatever target was typed.
  const kcal = Math.max(targets.kcal, FLOOR_KCAL[sex === 'female' ? 'female' : 'male']), p = targets.p > 0 ? targets.p : null;
  const cut = !paused && limit !== 'no-cut';
  const r = planChanges(items, { kcal, p, cut });
  const tol = Math.max(50, kcal * 0.03), isOver = totals.kcal > kcal + tol;
  const state = !cut && isOver ? 'no-cut' : r.changes.length ? 'change' : r.proteinShort ? 'more-protein' : r.over ? 'over' : r.under ? 'under' : 'fits';
  return {
    state, totals, kcal, p, tooLittle: totals.kcal < FLOOR_KCAL[sex === 'female' ? 'female' : 'male'], ...r, ideas: r.proteinShort ? proteinIdeas(answers, otherWords) : [],
    unknownProtein: p == null ? 0 : items.filter(i => i.one.p == null).length,
    pace: pace(burn, totals.kcal), paceAfter: r.changes.length ? pace(burn, r.after.kcal) : null,
  };
}
