// The food list the diary searches (diary.js): the Indian Nutrient Databank (INDB) and the two small
// gap-filler tables that come with it (USDA and UK foods), imported once by an admin into
// DATA_DIR/foods/indb.json, the everyday basics it lacks (basic-foods.js, public domain, so in the
// repository), plus each household's own foods and recipes (household.js).
//
// The INDB has no licence file, so it is never committed to the repository or built into an image:
// the server downloads it from the authors' GitHub when the admin asks, for private use on that
// server. The app credits it wherever its foods show.
import fs from 'node:fs';
import path from 'node:path';
import { atomicWrite } from './durable.js';
import { readXlsx } from './xlsx-lite.js';
import { BASIC_FOODS } from './basic-foods.js';

export const INDB_REPO = 'https://raw.githubusercontent.com/lindsayjaacks/Indian-Nutrient-Databank-INDB-/main/';
export const INDB_FILES = { indb: 'INDB.xlsx', usda: 'US_fct.xlsx', ukfct: 'UK_fct.xlsx' };
export const CREDIT = 'Indian Nutrient Databank (Vijayakumar et al., 2024), with its USDA and UK tables, USDA FoodData Central, and McCance and Widdowson\'s Composition of Foods 2021 (Open Government Licence v3.0)';

import { UNITS, UNIT_LABEL, gramsFor, macrosFor } from './food-core.js';
export { UNITS, UNIT_LABEL, gramsFor, macrosFor };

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

// The INDB works a recipe out from its ingredients and counts all the oil in the pan as eaten: its poori is
// 78% fat, 920 kcal for one. Measured poori takes up about 18% oil (Int J Food Sci Technol 2001, 36:407). So a
// cooked dish that comes out fattier than any fried food loses the oil that stayed in the pan: its fat is set to
// 20 g per 100 g (30 g for dry, crisp snacks), the rest of it is unchanged and the serving weighs that much
// less. An estimate, marked `est`. Dishes that really are that fatty (pickles, mayonnaise, sweets with nuts or
// khoya) are left alone.
const PAN_OIL_OVER = 30, FRIED_FAT = 20, CRISP_FAT = 30;
const REALLY_FATTY = /mayonnaise|dressing|tartare|pickle|baghar|kashmiri masala|burfi|ladoo|cookies|pastry|horns|salad|walnut|chocolate/i;
const CRISP = /namak para|mathri|papdi|\bsev\b|murukku|chips|khasta/i;
export function withoutPanOil(food) {
  const { f, kcal } = food.per100;
  if (food.src !== 'indb' || !food.serving || !(f > PAN_OIL_OVER) || REALLY_FATTY.test(food.name)) return food;
  const fat = CRISP.test(food.name) ? CRISP_FAT : FRIED_FAT;
  const oil = (f - fat) / (1 - fat / 100), left = 1 - oil / 100;   // grams of oil per 100 g that nobody ate
  const per100 = { kcal: r1((kcal - oil * 9) / left), f: fat };
  for (const k of ['p', 'c', 'fib']) per100[k] = food.per100[k] == null ? null : r1(food.per100[k] / left);
  if (!(per100.kcal >= fat * 9)) per100.kcal = r1(fat * 9 + 4 * ((per100.p || 0) + (per100.c || 0)));
  return { ...food, per100, est: true, ...(food.serving ? { serving: { ...food.serving, g: Math.max(5, Math.round(food.serving.g * left)) } } : {}) };
}

// Two foods of the INDB that count far too little for what people weigh: its boiled egg includes the water of
// the pan (45 kcal per 100 g; an egg has 155), and its banana is weighed with the skin on. The basics have
// both. They stay in `byId`, for what was logged with them, and are left out of what can be found.
const COUNTS_TOO_LITTLE = /^(boiled egg \(ubla anda\)|bananas, raw, flesh only, weighed with skin)$/i;

let cache = null; // { dir, mtime, data }
/** The imported list ({ importedAt, credit, foods }), or null before the first import. */
export function loadFoods(dataDir) {
  const f = foodsFile(dataDir);
  let st;
  try { st = fs.statSync(f); } catch { return null; }
  if (cache && cache.dir === dataDir && cache.mtime === st.mtimeMs) return cache.data;
  try {
    const data = JSON.parse(fs.readFileSync(f, 'utf8'));
    const all = [...data.foods.map(withoutPanOil), ...BASIC_FOODS];
    data.credit = CREDIT;
    data.byId = new Map(all.map(x => [x.id, x]));
    data.foods = all.filter(x => !COUNTS_TOO_LITTLE.test(x.name));
    cache = { dir: dataDir, mtime: st.mtimeMs, data };
    return data;
  } catch { return null; }
}

const words = q => String(q || '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);

// The same food, as people type it and as the list spells it: the INDB writes channa, poori, ladoo and
// burfi, and gives many dishes their English name only. A typed word also finds the others on its line,
// as whole words. "chana", "puri" or "sambhar" used to find nothing at all.
export const SAME = [
  'chana channa chane chole chhole chickpea', 'toor tur tuvar tuver arhar', 'rajma rajmah', 'moong mung', 'masoor masur',
  'chapati chapathi phulka roti', 'puri poori', 'paratha parantha parotta parata', 'bhatura bhature', 'idli idly',
  'dosa dosai', 'sambar sambhar', 'vada wada vadai', 'pulao pulav pulaav pilaf pilau', 'biryani biriyani briyani',
  'khichdi khichri khitchdi', 'halwa halva', 'ladoo laddu laddoo ladu', 'burfi barfi', 'rasgulla rasogulla',
  'kebab kabab kabob', 'pakora pakoda pakode bhajiya', 'keema kheema mince minced', 'bhartha bharta',
  'curd dahi yogurt yoghurt', 'buttermilk chaas chaach', 'matar mutter mattar pea', 'aloo alu potato', 'pyaaz pyaz onion',
  'tamatar tomato', 'palak spinach', 'gobi gobhi phoolgobhi cauliflower', 'pattagobhi cabbage', 'gajar carrot',
  'bhindi okra', 'baingan brinjal eggplant aubergine', 'lauki dudhi ghiya', 'karela karele bittergourd', 'kheera cucumber',
  'sooji suji rava semolina', 'besan gram', 'nachni ragi', 'makki makka maize corn', 'sabudana sago',
  'peanut groundnut moongfali mungfali moongphali', 'kaju cashew cashewnut', 'badam almond', 'pista pistachio', 'akhrot walnut',
  'khajur khajoor date', 'til sesame', 'nariyal coconut', 'kela banana', 'seb apple', 'anda ande egg', 'murgh chicken',
  'machli machhli fish', 'gosht mutton lamb', 'jhinga prawn shrimp', 'chawal rice', 'doodh milk',
  'orange santra', 'mango aam', 'grape angoor', 'papaya papita', 'pineapple ananas', 'watermelon tarbooz', 'pear nashpati',
  'guava amrud amrood', 'pomegranate anar', 'raisin kishmish', 'fig anjeer', 'beetroot beet chukandar', 'radish mooli', 'garlic lehsun',
  'ginger adrak', 'flaxseed linseed alsi', 'soya soy', 'wholemeal wholewheat', 'jaggery gud gur', 'courgette zucchini',
].map(l => l.split(' '));
const others = new Map();
for (const line of SAME) for (const w of line) others.set(w, line.filter(x => x !== w).map(x => [x, new RegExp('(?<![a-z])' + x + '(?:e?s)?(?![a-z])')]));

/** The other words for one word, as people type it and as the list spells it. */
export const otherWords = w => (others.get(w) || []).map(([x]) => x);

// One spelling for a word: singular, and the first of its line above ("anda" and "eggs" are both "anda").
const single = w => (w.length > 4 && /(?:toe|sse|xe|she|che)s$/.test(w) ? w.slice(0, -2) : w.length > 3 && /[^s]s$/.test(w) ? w.slice(0, -1) : w);
const FIRST = new Map(SAME.flatMap(line => line.map(w => [w, line[0]])));
export const canonical = w => FIRST.get(w) || FIRST.get(single(w)) || single(w);
/** The words of a food's name, each in its one spelling. */
export const nameWords = s => words(s).map(canonical);

/** Rank: whole query at the start, then a word starting with it, then every word present. */
export function score(name, q) {
  const n = name.toLowerCase();
  const typed = words(q);
  if (!typed.length) return 0;
  let also = 0;
  const ws = typed.map(w => {
    if (n.includes(w)) return w;
    if (n.includes(single(w))) return single(w);   // "apples", "eggs"
    const hit = (others.get(w) || []).find(([, re]) => re.test(n));
    if (hit) also++;
    return hit?.[0];
  });
  if (!ws.every(Boolean)) return 0;
  const whole = ws.join(' ');
  let s = 10;
  const esc = whole.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (n.startsWith(whole)) s += 50;
  else if (new RegExp('\\b' + esc).test(n)) s += 30;
  if (new RegExp('\\b' + esc + '\\b').test(n)) s += 20; // "dal" in "Dal makhani", not in "Dalia"
  // The food itself before what is made of it: "apple" is "Apple, raw" and then the apple cake.
  const asked = typed.map(canonical).join(' ');
  if (n.split(/[,(]/)[0] !== n && [n.split(/[,(]/)[0], ...(/^[^(]*\(([^)]*)\)(,.*)?$/.exec(n) || []).slice(1, 2)].some(x => nameWords(x).join(' ') === asked)) s += 60;
  for (const w of ws) if (new RegExp('\\b' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(n)) s += 5;
  return s + (also ? 0 : 100) - Math.min(n.length, 80) / 10;   // what was typed comes before another word for it
}

/** Search a list of foods; the best `limit` first. */
export function searchFoods(list, q, limit = 30) {
  const hits = [];
  for (const f of list) {
    const s = score(f.name, q);
    if (s > 0) hits.push([s, f]);
  }
  // Nothing has every word ("chana masala"): the foods that have most of them, rather than nothing.
  const ws = words(q);
  if (!hits.length && ws.length > 1) {
    for (const f of list) {
      const got = ws.filter(w => score(f.name, w) > 0);
      if (got.length) hits.push([got.length * 1000 + (got[0] === ws[0] ? 500 : 0) + score(f.name, got.join(' ')), f]);   // the first word names the food
    }
  }
  hits.sort((a, b) => b[0] - a[0] || a[1].name.localeCompare(b[1].name));
  return hits.slice(0, limit).map(h => h[1]);
}
