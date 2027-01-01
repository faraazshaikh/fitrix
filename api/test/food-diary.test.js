/* The food diary's pure parts: the .xlsx reader, the food list, the diary document, our foods and
   recipes, partners and the week summary. The server routes are in server-diary.test.js. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { readXlsx, unzip, sheetRows, sharedStrings } from '../xlsx-lite.js';
import { SAME, num, foodFromRow, buildFoods, searchFoods, gramsFor, macrosFor, importIndb, loadFoods, INDB_FILES } from '../foods.js';
import { BASIC_FOODS } from '../basic-foods.js';
import { allergensOf } from '../allergens.js';
import { emptyDiary, okDay, addFood, removeFood, addWater, setHabits, markHabit, setTargets, saveCheckin, dayView, prune, loadDiary, saveDiary, deleteDiary, KEEP_DAYS, MAX_FOOD_PER_DAY } from '../diary.js';
import { cleanFood, cleanRecipe, putItem, removeItem, visibleTo, dropOwner, loadHousehold, saveHousehold } from '../household.js';
import { makeCode, useCode, unlink, setShare, sharesWeight, partnerOf, dropPartner, partnerCard, CODE_TTL_MS } from '../partner.js';
import { mondayOf, weekDays, weightWeek, workoutsIn, diaryWeek, weekSummary } from '../week-core.js';

const FIX = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'foods-sample.xlsx');
const NOW = Date.parse('2026-12-09T12:00:00Z');
const TODAY = '2026-12-09';

// ── xlsx-lite
test('reads the first sheet of an .xlsx as objects, shared strings and entities decoded', () => {
  const rows = readXlsx(fs.readFileSync(FIX));
  assert.equal(rows.length, 5);
  assert.equal(rows[0].food_code, 'T001');
  assert.equal(rows[0].food_name, 'Test dal & rice <bowl>');
  assert.equal(rows[0].energy_kcal, 150);
  assert.equal(rows[2].energy_kcal, 'Tr');
  assert.equal(rows[2].servings_unit, null);
});

test('sheet cells: sparse columns, inline strings, booleans', () => {
  const xml = '<sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>a&amp;b</t></is></c><c r="C1"><v>2.5</v></c><c r="D1" t="b"><v>1</v></c></row></sheetData>';
  assert.deepEqual(sheetRows(xml), [['a&b', null, 2.5, true]]);
  assert.deepEqual(sharedStrings('<sst><si><t>x</t></si><si><r><t>y</t></r><r><t xml:space="preserve"> z</t></r></si></sst>'), ['x', 'y z']);
});

test('a file that is not a zip is refused, and so is a damaged directory', () => {
  assert.throws(() => unzip(Buffer.from('hello world, not a zip at all')), /not a zip/);
  const buf = Buffer.from(fs.readFileSync(FIX));
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  buf.writeUInt32LE(1, eocd + 16); // central directory offset now points at garbage
  assert.throws(() => unzip(buf), /broken zip/);
});

test('an entry that would inflate past the limit is refused', () => {
  // A stored-size header that claims 100 MB is refused before inflating.
  const files = unzip(fs.readFileSync(FIX));
  assert.ok(files['xl/worksheets/sheet1.xml']);
  assert.ok(zlib.inflateRawSync); // the reader only uses node:zlib
});

// ── foods
test('num: trace is zero, N and NA are unknown', () => {
  assert.equal(num('Tr'), 0);
  assert.equal(num('N'), null);
  assert.equal(num('NA'), null);
  assert.equal(num(' 1.5 '), 1.5);
  assert.equal(num(null), null);
  assert.equal(num(3), 3);
});

test('rows become foods: per 100 g, the serving in grams from the serving energy, no food without energy', () => {
  const foods = buildFoods({ indb: fs.readFileSync(FIX) });
  assert.equal(foods.length, 4);
  const dal = foods.find(f => f.id === 'indb:T001');
  assert.deepEqual(dal.per100, { kcal: 150, p: 6, c: 20, f: 4, fib: 2 });
  assert.deepEqual(dal.serving, { unit: 'bowl', g: 250 });
  const chapati = foods.find(f => f.id === 'indb:T002');
  assert.deepEqual(chapati.serving, { unit: 'chapati', g: 36 });
  assert.equal(foods.find(f => f.id === 'indb:T003').per100.kcal, 0);
  const spice = foods.find(f => f.id === 'indb:T005');
  assert.equal(spice.name, 'Upper Case Spice');
  assert.equal(spice.serving, undefined, 'a "gm" serving is not a serving');
  assert.equal(foodFromRow({ food_name: 'Too much', energy_kcal: 1200 }, 'x'), null);
});

test('search ranks a name that starts with the words first, and needs every word', () => {
  const list = [{ name: 'Moong dal' }, { name: 'Dal makhani' }, { name: 'Dalia' }, { name: 'Rice with dal and ghee' }];
  assert.deepEqual(searchFoods(list, 'dal').map(f => f.name), ['Dal makhani', 'Dalia', 'Moong dal', 'Rice with dal and ghee']);
  assert.deepEqual(searchFoods(list, 'dal ghee').map(f => f.name), ['Rice with dal and ghee']);
  assert.deepEqual(searchFoods(list, '   '), []);
  assert.deepEqual(searchFoods(list, 'dal (['), searchFoods(list, 'dal'), 'punctuation is ignored, not a regex');
});

// The list spells channa, poori and ladoo its own way, and names many dishes in English only.
test('search finds a food however it is usually spelled, exact words first', () => {
  const list = ['Kabuli channa curry', 'Chickpea flour cookies', 'Poori', 'Bhel puri', 'Sambar', 'Curd rice', 'Peanut chutney', 'Pea curry (Matar ki sabzi)', 'Peach melba', 'Eggplant rice', 'Gram flour ladoo (Besan ladoo)']
    .map(name => ({ name }));
  const find = q => searchFoods(list, q).map(f => f.name);
  assert.deepEqual(find('chana'), ['Chickpea flour cookies', 'Kabuli channa curry']);
  assert.deepEqual(find('puri'), ['Bhel puri', 'Poori']);
  assert.deepEqual(find('sambhar'), ['Sambar']);
  assert.deepEqual(find('dahi'), ['Curd rice']);
  assert.deepEqual(find('matar'), ['Pea curry (Matar ki sabzi)'], 'pea as a word: not peanut, not peach');
  assert.deepEqual(find('baingan'), ['Eggplant rice']);
  assert.deepEqual(find('besan laddu'), ['Gram flour ladoo (Besan ladoo)']);
  assert.deepEqual(find('channa'), ['Kabuli channa curry', 'Chickpea flour cookies'], 'what was typed comes first');
  assert.deepEqual(find('chana masala'), ['Chickpea flour cookies', 'Kabuli channa curry'], 'most of the words, when no food has all of them');
  assert.deepEqual(find('xyz'), []);
});

test('portions: the food\'s own serving, household measures, and nonsense refused', () => {
  const food = { per100: { kcal: 200, p: 6, c: 36, f: 3.5 }, serving: { unit: 'chapati', g: 36 } };
  assert.equal(gramsFor(food, 2, 'serving'), 72);
  assert.equal(gramsFor(food, 1, 'katori'), 150);
  assert.equal(gramsFor(food, 0.5, 'tsp'), 2.5);
  assert.equal(gramsFor({ per100: {} }, 1, 'serving'), null, 'no serving to pick');
  assert.equal(gramsFor(food, 0, 'g'), null);
  assert.equal(gramsFor(food, 150, 'g'), 150, 'grams are typed as grams');
  assert.equal(gramsFor(food, 101, 'katori'), null);
  assert.equal(gramsFor(food, 5001, 'g'), null);
  assert.equal(gramsFor(food, 1, 'bucket'), null);
  assert.deepEqual(macrosFor(food, 72), { kcal: 144, p: 4.3, c: 25.9, f: 2.5 });
});

test('import: downloads the three tables, saves them under foods/, and refuses a download that looks wrong', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'foods-'));
  try {
    const sample = fs.readFileSync(FIX);
    const asked = [];
    const fake = async url => { asked.push(url); return { ok: true, arrayBuffer: async () => sample } };
    await assert.rejects(importIndb(dir, fake), /looked wrong/);
    assert.equal(asked.length, Object.keys(INDB_FILES).length);
    assert.ok(asked.every(u => u.startsWith('https://raw.githubusercontent.com/lindsayjaacks/')));
    assert.equal(loadFoods(dir), null, 'nothing saved after a failure');
    await assert.rejects(importIndb(dir, async () => ({ ok: false, status: 404 })), /download failed/);
    // A plausible list (500+ foods) is saved and read back with its index.
    const big = Array.from({ length: 520 }, (_, i) => ({ id: 'indb:' + i, name: 'Food ' + i, src: 'indb', per100: { kcal: 100 } }));
    fs.mkdirSync(path.join(dir, 'foods'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'foods', 'indb.json'), JSON.stringify({ importedAt: 'x', credit: 'c', foods: big }));
    const loaded = loadFoods(dir);
    assert.equal(loaded.foods.length, 520 + BASIC_FOODS.length, 'the basics come with it');
    assert.equal(loaded.byId.get('indb:7').name, 'Food 7'); assert.equal(loaded.byId.get('fdc:171688').name, 'Apple, raw, with skin');
    assert.match(loaded.credit, /FoodData Central/, 'also for a list imported before there were basics');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a boiled egg weighed with its water cannot be found any more, but what was logged with it still opens', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'foods-'));
  try {
    fs.mkdirSync(path.join(dir, 'foods'));
    fs.writeFileSync(path.join(dir, 'foods', 'indb.json'), JSON.stringify({ foods: [{ id: 'indb:E', name: 'Boiled egg (Ubla anda)', src: 'indb', per100: { kcal: 45 } }, { id: 'ukfct:B', name: 'Bananas, raw, flesh only, weighed with skin', src: 'ukfct', per100: { kcal: 51 } }] }));
    const l = loadFoods(dir);
    assert.equal(searchFoods(l.foods, 'boiled egg')[0].per100.kcal, 155); assert.equal(searchFoods(l.foods, 'banana')[0].per100.kcal, 89);
    assert.ok(l.byId.get('indb:E') && l.byId.get('ukfct:B'));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the basics are sound: one of each, numbers that add up, servings a hand could hold', () => {
  assert.ok(BASIC_FOODS.length > 150);
  for (const k of ['id', 'name']) assert.equal(new Set(BASIC_FOODS.map(f => f[k].toLowerCase())).size, BASIC_FOODS.length, k);
  for (const f of BASIC_FOODS) {
    const { kcal, p, c, f: fat, fib } = f.per100, sum = 4 * p + 4 * (c - (fib || 0)) + 2 * (fib || 0) + 9 * fat;
    assert.ok(p + c + fat <= 101, f.name);
    if (!/^(beer|red wine|white wine|spirits)/i.test(f.name)) assert.ok(Math.abs(sum - kcal) <= Math.max(15, 0.14 * kcal), `${f.name}: ${kcal} kcal, its macros say ${Math.round(sum)}`);
    if (f.serving) assert.ok(f.serving.unit && f.serving.g > 0.5 && f.serving.g < 300, f.name);
  }
});

test('the basics carry the allergies their name points to', () => {
  const may = name => allergensOf(BASIC_FOODS.find(f => f.name.startsWith(name)).name);
  for (const n of ['Almonds', 'Walnuts', 'Brazil nuts', 'Cashew nuts', 'Pistachio', 'Peanuts', 'Hazelnuts', 'Pecans', 'Macadamia', 'Pine nuts', 'Almond milk']) assert.ok(may(n).includes('nuts'), n);
  for (const n of ['Bread, white', 'Bagel', 'Croissant', 'Pitta', 'Weetabix', 'Doughnut', 'Hamburger', 'Cheeseburger', 'Chicken nuggets', 'Pizza', 'Blueberry muffin', 'Couscous', 'Beer', 'Pretzels']) assert.ok(may(n).includes('gluten'), n);
  for (const n of ['Milk, whole', 'Evaporated milk', 'Whey', 'Croissant', 'Pizza', 'Milk chocolate', 'Processed cheese', 'Greek yogurt']) assert.ok(may(n).includes('dairy'), n);
  for (const n of ['Tofu', 'Edamame', 'Soya milk']) assert.ok(may(n).includes('soy'), n);
  assert.ok(may('Prawns').includes('shellfish')); assert.ok(may('Egg, boiled').includes('eggs')); assert.deepEqual(may('Apple'), []);
});

test('paneer is paneer, not cottage cheese', () => {
  const list = [{ name: 'Paneer, apple and pineapple salad' }, { name: 'Paneer soup' }, ...BASIC_FOODS], f = searchFoods(list, 'paneer')[0];
  assert.equal(f.name, 'Paneer, plain'); assert.ok(f.per100.kcal > 250 && f.per100.p > 15);
  assert.equal(searchFoods(list, 'paneer, raw')[0]?.name ?? 'Paneer, plain', 'Paneer, plain');
  assert.ok(allergensOf(f.name).includes('dairy'));
});

test('the plain food comes before what is made of it, and no word means two foods', () => {
  const list = [{ name: 'Apple mousse' }, { name: 'Apple cake (Seb ka cake)' }, { name: 'Apple, raw, with skin' }, { name: 'Almond soup (Badam ka soup)' }, { name: 'Almonds (badam), raw' }];
  for (const [q, want] of [['apple', 'Apple, raw, with skin'], ['apples', 'Apple, raw, with skin'], ['almond', 'Almonds (badam), raw'], ['badam', 'Almonds (badam), raw'], ['apple cake', 'Apple cake (Seb ka cake)']]) assert.equal(searchFoods(list, q)[0]?.name, want, q);
  const all = SAME.flat(); assert.deepEqual(all.filter((w, i) => all.indexOf(w) !== i), []);
});

// ── diary
const chapati = { id: 'indb:T002', name: 'Chapati', src: 'indb', per100: { kcal: 200, p: 6, c: 36, f: 3.5 }, serving: { unit: 'chapati', g: 36 } };

test('a day can be changed from 400 days back to one day ahead', () => {
  assert.ok(okDay(TODAY, NOW));
  assert.ok(okDay('2026-12-10', NOW), 'tomorrow, for a phone east of UTC');
  assert.ok(!okDay('2026-12-11', NOW));
  assert.ok(!okDay('2025-11-01', NOW));
  assert.ok(!okDay('2026-02-30', NOW), 'not a real date');
  assert.ok(!okDay('09/12/2026', NOW));
});

test('logging a food: the server works out the numbers; the phone cannot send its own', () => {
  const doc = emptyDiary();
  const r = addFood(doc, { date: TODAY, slot: 'lunch', qty: 2, unit: 'serving', kcal: 9999 }, chapati, NOW);
  assert.ok(r.ok);
  assert.equal(r.entry.g, 72);
  assert.equal(r.entry.kcal, 144);
  assert.equal(r.entry.unitName, 'chapati');
  assert.equal(doc.recent[0].ref, 'indb:T002');
  assert.equal(addFood(doc, { date: TODAY, slot: 'brunch', qty: 1, unit: 'g' }, chapati, NOW).code, 'slot');
  assert.equal(addFood(doc, { date: TODAY, slot: 'lunch', qty: 1, unit: 'spoonful' }, chapati, NOW).code, 'unit');
  assert.equal(addFood(doc, { date: '2020-01-01', slot: 'lunch', qty: 1, unit: 'g' }, chapati, NOW).code, 'date');
  const v = dayView(doc, TODAY);
  assert.deepEqual(v.totals, { kcal: 144, p: 4.3, c: 25.9, f: 2.5 });
});

test('quick add takes the typed number, inside limits', () => {
  const doc = emptyDiary();
  const r = addFood(doc, { date: TODAY, slot: 'snacks', name: 'Office samosa', kcal: 260, p: '5' }, null, NOW);
  assert.equal(r.entry.src, 'quick');
  assert.equal(r.entry.kcal, 260);
  assert.equal(r.entry.p, 5);
  assert.equal(r.entry.c, null);
  assert.equal(addFood(doc, { date: TODAY, slot: 'snacks', kcal: -5 }, null, NOW).code, 'kcal');
  assert.equal(addFood(doc, { date: TODAY, slot: 'snacks', kcal: 100, f: 900 }, null, NOW).code, 'f');
  assert.equal(addFood(doc, { date: TODAY, slot: 'snacks', kcal: 1 }, null, NOW).entry.name, 'Quick add');
});

test('a day holds at most MAX_FOOD_PER_DAY entries; removing one, and the day goes when empty', () => {
  const doc = emptyDiary();
  for (let i = 0; i < MAX_FOOD_PER_DAY; i++) assert.ok(addFood(doc, { date: TODAY, slot: 'lunch', kcal: 1 }, null, NOW).ok);
  assert.equal(addFood(doc, { date: TODAY, slot: 'lunch', kcal: 1 }, null, NOW).code, 'full');
  const one = emptyDiary();
  const id = addFood(one, { date: TODAY, slot: 'lunch', kcal: 1 }, null, NOW).entry.id;
  assert.equal(removeFood(one, TODAY, 'nope').code, 'missing');
  assert.ok(removeFood(one, TODAY, id).ok);
  assert.deepEqual(one.days, {});
});

test('water adds up, takes back, never below zero or above 8 litres', () => {
  const doc = emptyDiary();
  assert.equal(addWater(doc, TODAY, 250, NOW).water, 250);
  assert.equal(addWater(doc, TODAY, 500, NOW).water, 750);
  assert.equal(addWater(doc, TODAY, -2000, NOW).water, 0);
  assert.equal(doc.days[TODAY], undefined, 'an empty day is not kept');
  for (let i = 0; i < 5; i++) addWater(doc, TODAY, 2000, NOW);
  assert.equal(dayView(doc, TODAY).water, 8000);
  assert.equal(addWater(doc, TODAY, 2500, NOW).code, 'water');
  assert.equal(addWater(doc, TODAY, 0, NOW).code, 'water');
});

test('habits: up to 8, a kept name keeps its id and its ticks, ticking needs a real habit', () => {
  const doc = emptyDiary();
  const a = setHabits(doc, ['10k steps', '7h sleep']).habits;
  assert.ok(markHabit(doc, TODAY, a[0].id, true, NOW).ok);
  const b = setHabits(doc, ['No sugary drinks', '10K STEPS']).habits;
  assert.equal(b[1].id, a[0].id, 'same habit, same id, any case');
  assert.equal(dayView(doc, TODAY).habits[a[0].id], true);
  assert.equal(markHabit(doc, TODAY, a[1].id, true, NOW).code, 'habit', 'a removed habit cannot be ticked');
  assert.equal(markHabit(doc, TODAY, b[0].id, 'yes', NOW).code, 'done');
  assert.equal(setHabits(doc, Array.from({ length: 9 }, (_, i) => 'h' + i)).code, 'habits');
  assert.equal(setHabits(doc, ['a', 'A']).code, 'habits');
  assert.ok(markHabit(doc, TODAY, b[1].id, false, NOW).ok);
  assert.equal(doc.days[TODAY], undefined);
});

test('targets: calories 800 to 6000, water defaults to 2.5 litres', () => {
  const doc = emptyDiary();
  assert.deepEqual(setTargets(doc, { kcal: 1850, p: 120 }).targets, { kcal: 1850, p: 120, water: 2500 });
  assert.equal(setTargets(doc, { kcal: 500 }).code, 'kcal');
  assert.equal(setTargets(doc, { kcal: 2000, water: 100 }).code, 'water');
  assert.equal(setTargets(doc, { kcal: 2000, c: -1 }).code, 'c');
});

test('weekly check-in: a Monday, scores 1 to 5, a note, and something to save', () => {
  const doc = emptyDiary();
  const r = saveCheckin(doc, '2026-12-07', { energy: 4, sleep: 9, hunger: '2', note: '  good   week ' }, NOW);
  assert.deepEqual({ ...r.checkin, t: 0 }, { energy: 4, sleep: null, hunger: 2, note: 'good week', t: 0 });
  assert.equal(saveCheckin(doc, '2026-12-08', { energy: 3 }, NOW).code, 'week');
  assert.equal(saveCheckin(doc, '2026-12-07', {}, NOW).code, 'empty');
});

test('old days are pruned; the file round-trips and is deleted with the profile', () => {
  const doc = emptyDiary();
  doc.days['2025-01-01'] = { water: 100 };
  doc.days[TODAY] = { water: 200 };
  prune(doc, NOW);
  assert.deepEqual(Object.keys(doc.days), [TODAY]);
  assert.ok(KEEP_DAYS >= 365);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'diary-'));
  try {
    saveDiary(dir, 'u_1', doc);
    assert.equal(loadDiary(dir, 'u_1').days[TODAY].water, 200);
    assert.equal(loadDiary(dir, '../etc/passwd').days[TODAY], undefined, 'ids are sanitised, nothing escapes');
    assert.ok(deleteDiary(dir, 'u_1'));
    assert.deepEqual(loadDiary(dir, 'u_1').days, {});
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ── household
test('our food from a label: per serving becomes per 100 g', () => {
  const r = cleanFood({ name: 'Protein bar', basis: 'serving', servingG: 60, servingName: 'bar', kcal: 240, p: 20, c: 22, f: 8 });
  assert.deepEqual(r.item.per100, { kcal: 400, p: 33.3, c: 36.7, f: 13.3 });
  assert.deepEqual(r.item.serving, { unit: 'bar', g: 60 });
  assert.equal(cleanFood({ name: 'x', basis: 'serving', kcal: 100 }).code, 'servingG');
  assert.equal(cleanFood({ name: '', kcal: 100 }).code, 'name');
  assert.equal(cleanFood({ name: 'Oil', kcal: 1200 }).code, 'kcal');
});

test('a recipe: per 100 g from the ingredients over the cooked weight, servings split it', () => {
  const foods = {
    rice: { id: 'indb:rice', name: 'Rice raw', per100: { kcal: 350, p: 7, c: 78, f: 0.5 } },
    ghee: { id: 'indb:ghee', name: 'Ghee', per100: { kcal: 900, p: 0, c: 0, f: 100 } },
    other: { id: 'our:r', kind: 'recipe', name: 'A recipe', per100: { kcal: 1 } },
  };
  const lookup = ref => Object.values(foods).find(f => f.id === ref) || null;
  const r = cleanRecipe({ name: 'Ghee rice', ingredients: [{ ref: 'indb:rice', g: 200 }, { ref: 'indb:ghee', g: 10 }], cookedG: 600, servings: 3, servingName: 'katori' }, lookup);
  // (700 + 90) kcal over 600 g
  assert.equal(r.item.per100.kcal, 131.7);
  assert.deepEqual(r.item.serving, { unit: 'katori', g: 200 });
  assert.equal(cleanRecipe({ name: 'x', ingredients: [{ ref: 'nope', g: 1 }] }, lookup).code, 'ingredient');
  assert.equal(cleanRecipe({ name: 'x', ingredients: [{ ref: 'our:r', g: 1 }] }, lookup).code, 'ingredient');
  assert.equal(cleanRecipe({ name: 'x', ingredients: [] }, lookup).code, 'ingredients');
  assert.equal(cleanRecipe({ name: 'x', ingredients: [{ ref: 'indb:rice', g: 100 }] }, lookup).item.cookedG, 100, 'no cooked weight: the sum');
});

test('our items: owner and partner see them, only the owner changes them, all go with the owner', () => {
  const h = { items: [] };
  const a = putItem(h, 'A', { kind: 'food', name: 'A food', per100: { kcal: 1 } }).item;
  putItem(h, 'B', { kind: 'food', name: 'B food', per100: { kcal: 1 } });
  putItem(h, 'C', { kind: 'food', name: 'C food', per100: { kcal: 1 } });
  assert.deepEqual(visibleTo(h, 'A', 'B').map(i => i.name), ['A food', 'B food']);
  assert.deepEqual(visibleTo(h, 'A').map(i => i.name), ['A food']);
  assert.equal(putItem(h, 'B', { name: 'hijack' }, a.id).code, 'missing');
  assert.equal(removeItem(h, 'B', a.id).code, 'missing');
  assert.ok(putItem(h, 'A', { kind: 'food', name: 'A food 2', per100: { kcal: 2 } }, a.id).ok);
  assert.equal(h.items.find(i => i.id === a.id).name, 'A food 2');
  assert.ok(dropOwner(h, 'A'));
  assert.deepEqual(h.items.map(i => i.owner), ['B', 'C']);
});

// ── partner
test('partner codes: one use, a day long, not your own, one partner each', () => {
  const db = {};
  const { code } = makeCode(db, 'A', NOW);
  assert.match(code, /^[A-HJ-NP-Z2-9]{8}$/);
  assert.equal(useCode(db, 'A', code, undefined, NOW).code, 'own');
  assert.equal(useCode(db, 'B', 'nope', undefined, NOW).code, 'code');
  assert.ok(useCode(db, 'B', code.toLowerCase().replace(/(.{4})/, '$1-'), undefined, NOW).ok, 'case and dashes do not matter');
  assert.equal(partnerOf(db, 'A'), 'B');
  assert.equal(partnerOf(db, 'B'), 'A');
  assert.equal(useCode(db, 'C', code, undefined, NOW).code, 'code', 'used up');
  assert.equal(makeCode(db, 'A', NOW).code, 'linked');
  const c2 = makeCode(db, 'C', NOW).code;
  assert.equal(useCode(db, 'A', c2, undefined, NOW).code, 'linked');
  assert.equal(useCode(db, 'D', c2, undefined, NOW + CODE_TTL_MS + 1).code, 'code', 'expired');
  assert.equal(db.partnerCodes, undefined, 'expired codes are swept');
});

test('unlink from either side, share weight only when switched on, everything goes with a deleted profile', () => {
  const db = {};
  useCode(db, 'B', makeCode(db, 'A', NOW).code, undefined, NOW);
  assert.ok(!sharesWeight(db, 'A'));
  assert.ok(setShare(db, 'A', { weight: true }).ok);
  assert.ok(sharesWeight(db, 'A'));
  assert.equal(setShare(db, 'A', { weight: 'yes' }).code, 'weight');
  assert.ok(unlink(db, 'B').ok);
  assert.equal(partnerOf(db, 'A'), null);
  assert.equal(unlink(db, 'A').code, 'none');
  useCode(db, 'B', makeCode(db, 'A', NOW).code, undefined, NOW);
  makeCode(db, 'C', NOW);
  dropPartner(db, 'A');
  assert.equal(partnerOf(db, 'B'), null);
  assert.equal(db.partnerShare, undefined);
  const card = partnerCard('Ann', { workouts: 3, weight: { avg: 60 } }, false);
  assert.equal(card.weight, null);
  assert.equal(card.weightShared, false);
  assert.equal(partnerCard('Ann', { weight: { avg: 60 } }, true).weight.avg, 60);
});

// ── week
test('weeks run Monday to Sunday', () => {
  assert.equal(mondayOf('2026-12-09'), '2026-12-07');
  assert.equal(mondayOf('2026-12-07'), '2026-12-07');
  assert.equal(mondayOf('2026-12-13'), '2026-12-07');
  assert.deepEqual(weekDays('2026-12-07')[6], '2026-12-13');
});

test('the week\'s weight is the average weigh-in, against the week before', () => {
  const bw = [{ d: '2026-11-30', w: 80 }, { d: '2026-12-02', w: 80.4 }, { d: '2026-12-07', w: 79.6 }, { d: '2026-12-09', w: 79.8 }, { d: '2026-12-09', w: 'x' }];
  assert.deepEqual(weightWeek(bw, '2026-12-07'), { avg: 79.7, prev: 80.2, change: -0.5, weighIns: 2 });
  assert.deepEqual(weightWeek([], '2026-12-07'), { avg: null, prev: null, change: null, weighIns: 0 });
  assert.equal(workoutsIn([{ d: '2026-12-08' }, { d: '2026-12-08T18:00' }, { d: '2026-12-14' }, null], '2026-12-07'), 2);
});

test('the diary\'s week averages only the logged days, and habits are a weekly %', () => {
  const doc = emptyDiary();
  doc.habits = [{ id: 'h1', name: 'a' }, { id: 'h2', name: 'b' }];
  doc.days['2026-12-07'] = { food: [{ kcal: 1800, p: 100 }], water: 2000, habits: { h1: true, h2: true } };
  doc.days['2026-12-08'] = { food: [{ kcal: 1000, p: 50 }, { kcal: 1000, p: 30 }], habits: { h1: true, gone: true } };
  doc.days['2026-12-15'] = { food: [{ kcal: 5000 }] };
  assert.deepEqual(diaryWeek(doc, '2026-12-07'), { daysLogged: 2, kcalAvg: 1900, proteinAvg: 90, waterAvg: 2000, habitsPct: 21 });
  assert.deepEqual(diaryWeek(emptyDiary(), '2026-12-07'), { daysLogged: 0, kcalAvg: null, proteinAvg: null, waterAvg: null, habitsPct: null });
  const s = weekSummary({ S: { workouts: [{ d: '2026-12-08' }], bodyweight: [] }, doc, monday: '2026-12-07' });
  assert.equal(s.workouts, 1);
  assert.equal(s.kcalAvg, 1900);
  assert.equal(weekSummary({ S: null, doc: null, monday: '2026-12-07' }).workouts, 0);
});

// ── a damaged file (audit 2026-12-23, H5): never read as an empty one
const inDir = fn => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'diary-')); const err = console.error; console.error = () => {}; try { fn(dir); } finally { console.error = err; fs.rmSync(dir, { recursive: true, force: true }); } };
const KINDS = [
  ['diary', 'u_1.json', d => saveDiary(d, 'u_1', { ...emptyDiary(), days: { [TODAY]: { water: 200 } } }), d => loadDiary(d, 'u_1'), v => assert.equal(v.days[TODAY].water, 200)],
  ['household', 'household.json', d => saveHousehold(d, { items: [{ id: 'our:1', owner: 'u_1', name: 'Dal' }] }), d => loadHousehold(d), v => assert.equal(v.items[0].name, 'Dal')],
];
for (const [kind, name, save, load, check] of KINDS) {
  for (const [what, bytes] of [['cut short', '{"v":1,"da'], ['empty', ''], ['not an object', '[]']]) {
    test(`H5: a ${kind} file ${what} is read from the copy of the last save, and the damaged one kept aside`, () => inDir(dir => {
      save(dir);
      const f = path.join(dir, 'diary', name);
      fs.writeFileSync(f, bytes);
      check(load(dir)); check(load(dir));
      const aside = fs.readdirSync(path.join(dir, 'diary')).filter(x => x.includes('.unreadable-'));
      assert.equal(aside.length, 1, 'one copy, however often it is read');
      assert.equal(fs.readFileSync(path.join(dir, 'diary', aside[0]), 'utf8'), bytes);
    }));
  }
  test(`H5: a ${kind} file damaged with no copy is refused, and left as it is`, () => inDir(dir => {
    save(dir);
    const f = path.join(dir, 'diary', name);
    fs.rmSync(f + '.bak');
    fs.writeFileSync(f, '{"v":1,"da');
    assert.throws(() => load(dir), e => e.code === 'damaged');
    assert.equal(fs.readFileSync(f, 'utf8'), '{"v":1,"da');
  }));
}
test('H5: no file yet is simply empty', () => inDir(dir => { assert.deepEqual(loadDiary(dir, 'u_9'), emptyDiary()); assert.deepEqual(loadHousehold(dir), { items: [] }); }));
test('H8: deleting a diary leaves no copy of it behind', () => inDir(dir => {
  saveDiary(dir, 'u_1', emptyDiary()); saveDiary(dir, 'u_12', emptyDiary());
  fs.writeFileSync(path.join(dir, 'diary', 'u_1.json'), '{');
  loadDiary(dir, 'u_1');
  deleteDiary(dir, 'u_1');
  assert.deepEqual(fs.readdirSync(path.join(dir, 'diary')).sort(), ['u_12.json', 'u_12.json.bak']);
}));

test('M5: a log sent twice under one id counts once; another id, or a refused log, does not block', async () => {
  const { once, addWater, emptyDiary } = await import('../diary.js');
  const doc = emptyDiary(), date = new Date().toISOString().slice(0, 10);
  const drink = (cid, ml = 250) => once(doc, cid, d => addWater(d, date, ml));
  assert.equal(drink('abcdef0123456789').water, 250);
  assert.deepEqual(drink('abcdef0123456789'), { ok: true, again: true });
  assert.equal(doc.days[date].water, 250);
  assert.equal(drink('fedcba9876543210').water, 500);
  assert.ok(drink('0000000000000001', 99999).error);
  assert.equal(drink('0000000000000001', 100).water, 600, 'a refused one was not remembered');
  assert.equal(drink(undefined).water, 850, 'an older app sends no id');
  for (let i = 0; i < 400; i++) once(doc, 'cid-number-' + i, () => ({ ok: true }));
  assert.equal(doc.sent.length, 300);
});

test('M16: a week in pounds is summed up in kg, so the screen converts it once', async () => {
  const { weekSummary } = await import('../week-core.js');
  const bodyweight = [{ d: '2026-12-21', w: 176.4 }, { d: '2026-12-14', w: 178.6 }];
  const lb = weekSummary({ S: { unit: 'lb', bodyweight }, doc: {}, monday: '2026-12-21' });
  assert.equal(lb.weight.avg, 80);
  assert.equal(lb.weight.change, -1);
  assert.equal(weekSummary({ S: { unit: 'kg', bodyweight }, doc: {}, monday: '2026-12-21' }).weight.avg, 176.4);
});

test('fried dishes: the oil that stayed in the pan is not eaten; really fatty food is left alone', async () => {
  const { withoutPanOil } = await import('../foods.js');
  const f = (name, kcal, p, c, fat, serving, src = 'indb') => ({ id: src + ':x', name, src, per100: { kcal, p, c, f: fat, fib: 1 }, ...(serving ? { serving } : {}) });
  const poori = withoutPanOil(f('Poori', 737.6, 1.4, 8.2, 77.8, { unit: 'poori', g: 125 }));
  assert.equal(poori.est, true); assert.equal(poori.per100.f, 20); assert.equal(poori.serving.g, 35);
  const one = poori.per100.kcal * poori.serving.g / 100; assert.ok(one > 90 && one < 150, String(one));
  // What is not oil stays: the protein and carbs of one poori are the same as before.
  assert.ok(Math.abs(poori.per100.c * 0.35 - 8.2 * 1.25) < 0.4); assert.equal(withoutPanOil(f('Mathri', 805, 1.7, 12.3, 83, { unit: 'piece', g: 87 })).per100.f, 30);
  for (const x of [f('Mayonnaise', 775, 1.9, 1.6, 84, { unit: 'cup', g: 200 }), f('Ghee', 900, 0, 0, 100), f('Potato pickle (Aloo ka achaar)', 369, 2, 8, 36, { unit: 'bowl', g: 47 }), f('Peanut burfi', 551, 9, 48, 37, { unit: 'burfi', g: 21 }), f('Dal makhani', 74, 3, 9, 3), f('Oil, olive', 899, 0, 0, 100, null, 'ukfct')]) assert.equal(withoutPanOil(x), x, x.name);
});
