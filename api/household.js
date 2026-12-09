// "Our foods" and "our recipes": what a person adds themselves (from a label, or a dish cooked at
// home), kept in DATA_DIR/diary/household.json. Each item has an owner; the owner and the owner's
// partner (partner.js) can find and log it, and only the owner can change or delete it.
// A recipe is its ingredients with grams plus the cooked weight, so its values per 100 g follow
// from the ingredients, the way the INDB itself builds its dishes.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { atomicWrite } from './durable.js';

export const MAX_ITEMS_PER_PERSON = 300;
export const MAX_INGREDIENTS = 30;

const text = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const r1 = n => Math.round(n * 10) / 10;
const fileOf = dataDir => path.join(dataDir, 'diary', 'household.json');

export function loadHousehold(dataDir) {
  try {
    const d = JSON.parse(fs.readFileSync(fileOf(dataDir), 'utf8'));
    return d && Array.isArray(d.items) ? d : { items: [] };
  } catch { return { items: [] }; }
}

export function saveHousehold(dataDir, h) {
  fs.mkdirSync(path.dirname(fileOf(dataDir)), { recursive: true });
  atomicWrite(fileOf(dataDir), JSON.stringify(h));
}

/** The items a person may see: their own and their partner's. */
export const visibleTo = (h, uid, partnerId = null) => h.items.filter(i => i.owner === uid || (partnerId && i.owner === partnerId));

function macro(raw, k, max) {
  if (raw[k] == null || raw[k] === '') return { v: null };
  const v = Number(raw[k]);
  if (!Number.isFinite(v) || v < 0 || v > max) return { error: k + ' is out of range' };
  return { v };
}

/**
 * A food from a label: values per 100 g, or per serving with the serving's weight in grams (turned
 * into per 100 g here, so every food in the app is stored the same way).
 */
export function cleanFood(raw) {
  if (!raw || typeof raw !== 'object') return { error: 'food missing', code: 'food' };
  const name = text(raw.name, 80);
  if (!name) return { error: 'name the food', code: 'name' };
  const basis = raw.basis === 'serving' ? 'serving' : '100g';
  const servingG = raw.servingG == null || raw.servingG === '' ? null : Number(raw.servingG);
  if (basis === 'serving' && !(servingG > 0 && servingG <= 2000)) return { error: 'give the serving weight in grams', code: 'servingG' };
  if (servingG != null && !(servingG > 0 && servingG <= 2000)) return { error: 'serving weight must be 1 to 2000 g', code: 'servingG' };
  const kcal = Number(raw.kcal);
  if (!Number.isFinite(kcal) || kcal < 0 || kcal > (basis === 'serving' ? 5000 : 950)) return { error: 'calories are out of range', code: 'kcal' };
  const m = {};
  for (const k of ['p', 'c', 'f']) {
    const r = macro(raw, k, basis === 'serving' ? 500 : 100);
    if (r.error) return { error: r.error, code: k };
    m[k] = r.v;
  }
  const k100 = basis === 'serving' ? 100 / servingG : 1;
  const per100 = { kcal: r1(kcal * k100), p: m.p == null ? null : r1(m.p * k100), c: m.c == null ? null : r1(m.c * k100), f: m.f == null ? null : r1(m.f * k100) };
  if (per100.kcal > 950) return { error: 'that is more energy than any food has', code: 'kcal' };
  const out = { kind: 'food', name, per100 };
  if (servingG) out.serving = { unit: text(raw.servingName, 30) || 'serving', g: r1(servingG) };
  return { item: out };
}

/**
 * A recipe. `lookup(ref)` finds an ingredient (an INDB food or one of the person's visible items).
 * `cookedG` is what the pot weighs when done (water lost or taken up); without it, the sum of the
 * ingredients. `servings` splits it into equal servings.
 */
export function cleanRecipe(raw, lookup) {
  if (!raw || typeof raw !== 'object') return { error: 'recipe missing', code: 'recipe' };
  const name = text(raw.name, 80);
  if (!name) return { error: 'name the recipe', code: 'name' };
  const list = Array.isArray(raw.ingredients) ? raw.ingredients : [];
  if (!list.length) return { error: 'add at least one ingredient', code: 'ingredients' };
  if (list.length > MAX_INGREDIENTS) return { error: 'up to ' + MAX_INGREDIENTS + ' ingredients', code: 'ingredients' };
  const ingredients = [];
  let grams = 0, kcal = 0, p = 0, c = 0, f = 0;
  for (const x of list) {
    const food = x && lookup(x.ref);
    if (!food) return { error: 'an ingredient is not in the list', code: 'ingredient' };
    if (food.kind === 'recipe') return { error: 'a recipe cannot hold another recipe', code: 'ingredient' };
    const g = Number(x.g);
    if (!(g > 0 && g <= 10000)) return { error: 'ingredient grams must be 1 to 10000', code: 'grams' };
    const k = g / 100, v = food.per100 || {};
    grams += g; kcal += (v.kcal || 0) * k; p += (v.p || 0) * k; c += (v.c || 0) * k; f += (v.f || 0) * k;
    ingredients.push({ ref: food.id, name: food.name, g: r1(g) });
  }
  const cooked = raw.cookedG == null || raw.cookedG === '' ? grams : Number(raw.cookedG);
  if (!(cooked > 0 && cooked <= 30000)) return { error: 'cooked weight must be 1 to 30000 g', code: 'cookedG' };
  const servings = raw.servings == null || raw.servings === '' ? null : Math.round(Number(raw.servings));
  if (servings != null && !(servings >= 1 && servings <= 50)) return { error: 'servings must be 1 to 50', code: 'servings' };
  const k100 = 100 / cooked;
  const out = {
    kind: 'recipe', name, ingredients, cookedG: r1(cooked),
    per100: { kcal: r1(kcal * k100), p: r1(p * k100), c: r1(c * k100), f: r1(f * k100) },
  };
  if (servings) out.serving = { unit: text(raw.servingName, 30) || 'serving', g: r1(cooked / servings) };
  return { item: out };
}

/** Add or (with `id`) replace one of the owner's items. */
export function putItem(h, uid, item, id = null, now = Date.now()) {
  if (id) {
    const i = h.items.findIndex(x => x.id === id);
    if (i < 0 || h.items[i].owner !== uid) return { error: 'not found', code: 'missing' };
    h.items[i] = { ...item, id, owner: uid, src: 'ours', t: now };
    return { ok: true, item: h.items[i] };
  }
  if (h.items.filter(x => x.owner === uid).length >= MAX_ITEMS_PER_PERSON) return { error: 'that is the most you can keep', code: 'full' };
  const it = { ...item, id: 'our:' + crypto.randomBytes(6).toString('base64url'), owner: uid, src: 'ours', t: now };
  h.items.push(it);
  return { ok: true, item: it };
}

export function removeItem(h, uid, id) {
  const i = h.items.findIndex(x => x.id === id);
  if (i < 0 || h.items[i].owner !== uid) return { error: 'not found', code: 'missing' };
  h.items.splice(i, 1);
  return { ok: true };
}

/** Everything a deleted profile owned goes with it. */
export function dropOwner(h, uid) {
  const before = h.items.length;
  h.items = h.items.filter(x => x.owner !== uid);
  return before !== h.items.length;
}
