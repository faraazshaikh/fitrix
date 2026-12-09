// The food list the diary searches (diary.js): the Indian Nutrient Databank (INDB) and the two small
// gap-filler tables that come with it (USDA and UK foods), imported once by an admin into
// DATA_DIR/foods/indb.json, plus each household's own foods and recipes (household.js).
//
// The INDB has no licence file, so it is never committed to the repository or built into an image:
// the server downloads it from the authors' GitHub when the admin asks, for private use on that
// server. The app credits it wherever its foods show.
import fs from 'node:fs';
import path from 'node:path';
import { atomicWrite } from './durable.js';
import { readXlsx } from './xlsx-lite.js';

export const INDB_REPO = 'https://raw.githubusercontent.com/lindsayjaacks/Indian-Nutrient-Databank-INDB-/main/';
export const INDB_FILES = { indb: 'INDB.xlsx', usda: 'US_fct.xlsx', ukfct: 'UK_fct.xlsx' };
export const CREDIT = 'Indian Nutrient Databank (Vijayakumar et al., 2024), with its USDA and UK tables';

// Household measures anyone can pick, in grams. A food's own serving (a chapati, a bowl of dal, a
// tea cup) comes from the data and is offered first.
export const UNITS = { g: 1, ml: 1, katori: 150, tsp: 5, tbsp: 15, cup: 240 };
export const UNIT_LABEL = { g: 'g', ml: 'ml', katori: 'katori (150 g)', tsp: 'tsp (5 g)', tbsp: 'tbsp (15 g)', cup: 'cup (240 g)', serving: 'serving' };

// 'Tr' (trace) is zero; 'N', 'NA', blanks and anything else are "not known".
export function num(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string') return null;
  const s = v.trim();
  if (/^tr$/i.test(s)) return 0;
  const n = Number(s);
  return s && Number.isFinite(n) ? n : null;
}

const r1 = n => (n == null ? null : Math.round(n * 10) / 10);
const titleCase = s => (/[a-z]/.test(s) ? s : s.toLowerCase().replace(/\b([a-z])/g, c => c.toUpperCase()));

/** One spreadsheet row as a food, or null when it has no energy value. */
export function foodFromRow(row, src) {
  const kcal = num(row.energy_kcal);
  const name = typeof row.food_name === 'string' ? titleCase(row.food_name.trim()).slice(0, 120) : '';
  if (!name || kcal == null || kcal < 0 || kcal > 950) return null;
  const food = {
    id: src + ':' + String(row.food_code || row.food_code_org || name).trim(),
    name, src,
    per100: { kcal: r1(kcal), p: r1(num(row.protein_g)), c: r1(num(row.carb_g)), f: r1(num(row.fat_g)), fib: r1(num(row.fibre_g)) },
  };
  const unit = typeof row.servings_unit === 'string' ? row.servings_unit.trim().slice(0, 40) : '';
  const sk = num(row.unit_serving_energy_kcal);
  if (unit && sk != null && kcal > 0) {
    const g = Math.round((sk / kcal) * 100);
    if (g >= 5 && g <= 2000 && unit !== 'gm' && unit !== 'ml') food.serving = { unit, g };
  }
  return food;
}

/** Turn the three downloaded spreadsheets into one list (duplicate ids keep the first). */
export function buildFoods(buffers) {
  const seen = new Set();
  const out = [];
  for (const src of Object.keys(INDB_FILES)) {
    if (!buffers[src]) continue;
    for (const row of readXlsx(buffers[src])) {
      const f = foodFromRow(row, src);
      if (f && !seen.has(f.id)) { seen.add(f.id); out.push(f); }
    }
  }
  return out;
}

const foodsFile = dataDir => path.join(dataDir, 'foods', 'indb.json');

/** Download, convert and save. `fetchImpl` is injectable for the tests. */
export async function importIndb(dataDir, fetchImpl = fetch, now = Date.now()) {
  const buffers = {};
  for (const [src, file] of Object.entries(INDB_FILES)) {
    const r = await fetchImpl(INDB_REPO + file, { signal: AbortSignal.timeout(60000) });
    if (!r.ok) throw new Error('download failed for ' + file + ' (' + r.status + ')');
    buffers[src] = Buffer.from(await r.arrayBuffer());
  }
  const foods = buildFoods(buffers);
  if (foods.length < 500) throw new Error('the download looked wrong (only ' + foods.length + ' foods)');
  fs.mkdirSync(path.dirname(foodsFile(dataDir)), { recursive: true });
  atomicWrite(foodsFile(dataDir), JSON.stringify({ importedAt: new Date(now).toISOString(), credit: CREDIT, foods }));
  cache = null;
  return { count: foods.length, importedAt: new Date(now).toISOString() };
}

let cache = null; // { dir, mtime, data }
/** The imported list ({ importedAt, credit, foods }), or null before the first import. */
export function loadFoods(dataDir) {
  const f = foodsFile(dataDir);
  let st;
  try { st = fs.statSync(f); } catch { return null; }
  if (cache && cache.dir === dataDir && cache.mtime === st.mtimeMs) return cache.data;
  try {
    const data = JSON.parse(fs.readFileSync(f, 'utf8'));
    data.byId = new Map(data.foods.map(x => [x.id, x]));
    data.keys = data.foods.map(x => x.name.toLowerCase());
    cache = { dir: dataDir, mtime: st.mtimeMs, data };
    return data;
  } catch { return null; }
}

const words = q => String(q || '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);

/** Rank: whole query at the start, then a word starting with it, then every word present. */
export function score(name, q) {
  const n = name.toLowerCase();
  const ws = words(q);
  if (!ws.length) return 0;
  if (!ws.every(w => n.includes(w))) return 0;
  const whole = ws.join(' ');
  let s = 10;
  if (n.startsWith(whole)) s += 50;
  else if (new RegExp('\\b' + whole.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(n)) s += 30;
  for (const w of ws) if (new RegExp('\\b' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(n)) s += 5;
  return s - Math.min(n.length, 80) / 10;
}

/** Search a list of foods; the best `limit` first. */
export function searchFoods(list, q, limit = 30) {
  const hits = [];
  for (const f of list) {
    const s = score(f.name, q);
    if (s > 0) hits.push([s, f]);
  }
  hits.sort((a, b) => b[0] - a[0] || a[1].name.localeCompare(b[1].name));
  return hits.slice(0, limit).map(h => h[1]);
}

/** Grams for an amount of a food: `qty` of `unit` ('serving' is the food's own). Null if not possible. */
export function gramsFor(food, qty, unit) {
  const q = Number(qty);
  if (!Number.isFinite(q) || q <= 0 || q > 100) return null;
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
