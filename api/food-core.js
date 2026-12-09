// Portions and the energy in them, shared by the server (foods.js, diary.js) and the phone
// (frontend/src/lib/food-diary.js), so the number on screen before saving is the number saved.
// Pure: no node imports.

// Household measures anyone can pick, in grams. A food's own serving (a chapati, a bowl of dal, a
// tea cup) comes from the data and is offered first.
export const UNITS = { g: 1, ml: 1, katori: 150, tsp: 5, tbsp: 15, cup: 240 };
export const UNIT_LABEL = { g: 'g', ml: 'ml', katori: 'katori (150 g)', tsp: 'tsp (5 g)', tbsp: 'tbsp (15 g)', cup: 'cup (240 g)', serving: 'serving' };

/** Grams for an amount of a food: `qty` of `unit` ('serving' is the food's own). Null if not possible. */
export function gramsFor(food, qty, unit) {
  const q = Number(qty);
  // Grams and ml are typed as the amount itself (150 g); everything else is a count (2 chapatis).
  const max = unit === 'g' || unit === 'ml' ? 5000 : 100;
  if (!Number.isFinite(q) || q <= 0 || q > max) return null;
  let per;
  if (unit === 'serving') per = food.serving && food.serving.g;
  else per = UNITS[unit];
  if (!per) return null;
  const g = q * per;
  return g > 0 && g <= 5000 ? Math.round(g * 10) / 10 : null;
}

/** Energy and macros for `grams` of a food, rounded for display and storage. */
export function macrosFor(food, grams) {
  const k = grams / 100, p = food.per100 || {};
  const m = v => (v == null ? null : Math.round(v * k * 10) / 10);
  return { kcal: Math.round((p.kcal || 0) * k), p: m(p.p), c: m(p.c), f: m(p.f) };
}
