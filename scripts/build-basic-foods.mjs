#!/usr/bin/env node
/**
 * Build api/basic-foods.js: everyday basics (fruit, nuts, milk, plain meat and fish, bread, vegetables) that
 * the Indian Nutrient Databank does not have, from the USDA's FoodData Central, "SR Legacy" (April 2018).
 * That data is in the public domain (CC0 1.0), so unlike the INDB it may be committed here.
 *
 * Usage: node scripts/build-basic-foods.mjs <folder of the unzipped CSV files>
 *   from https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_sr_legacy_food_csv_2018-04.zip
 *
 * PICKS only chooses and names: every number, the weight of a serving too, is copied from the USDA files.
 * A name says what a person would say, with the Indian name in brackets where the search does not know it.
 * To add a food: its FDC id, a name, and for a serving its unit and the USDA portion it is (as written there).
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const PICKS = `
# Fruit
171688|Apple, raw, with skin|apple|medium (3" dia)
169097|Orange (santra), raw|orange|fruit (2-5/8" dia)
173944|Banana, raw|banana|medium (7" to 7-7/8" long)
174683|Grapes (angoor), raw
169910|Mango (aam), raw
169926|Papaya (papita), raw
169124|Pineapple (ananas), raw
167765|Watermelon (tarbooz), raw
169092|Melon, cantaloupe (kharbooja), raw
167762|Strawberries, raw|strawberry|medium (1-1/4" dia)
171711|Blueberries, raw
167755|Raspberries, raw
169118|Pear (nashpati), raw|pear|medium
173044|Guava (amrud), raw|guava|fruit, without refuse
169134|Pomegranate (anar), raw
168153|Kiwi fruit, raw|kiwi|fruit (2" dia)
169949|Plum, raw|plum|fruit (2-1/8" dia)
169928|Peach, raw|peach|medium (2-2/3" dia)
168195|Clementine, raw|clementine|fruit
169105|Tangerine, raw|tangerine|medium (2-1/2" dia)
173033|Grapefruit, raw
167746|Lemon, raw, without peel|lemon|fruit (2-1/8" dia)
171705|Avocado, raw
168191|Date, medjool|date|date, pitted
171726|Date, deglet noor|date|date, pitted
168165|Raisins (kishmish)
173021|Fig, raw|fig|medium (2-1/4" dia)
174665|Fig, dried (anjeer)|fig|fig
173941|Apricots, dried (khubani)
168162|Prunes|prune|prune, pitted
171723|Cranberries, dried, sweetened
169086|Lychee (litchi), raw|lychee|fruit without refuse
171719|Cherries, raw|cherry|cherry
170169|Coconut, fresh, raw
# Nuts and seeds
170567|Almonds (badam), raw|almond|almond
170187|Walnuts (akhrot), raw|walnut|cup, in shell, edible yield (7 nuts)|7
170569|Brazil nuts, raw|nut|kernel
170162|Cashew nuts (kaju), raw
170571|Cashew nuts, roasted, unsalted
170184|Pistachio nuts (pista), raw|nut|kernel
172430|Peanuts (moongfali), raw
170581|Hazelnuts, raw|nut|oz (21 whole kernels)|21
170182|Pecans, raw
170178|Macadamia nuts, raw
170591|Pine nuts
170556|Pumpkin seeds, dried
170562|Sunflower seeds, dried
169414|Flaxseed (alsi), whole
170554|Chia seeds, dried
# Milk, cheese and eggs
172217|Milk, whole
171267|Milk, semi-skimmed (2% fat)
171269|Milk, skimmed
171280|Buffalo milk, whole
172194|Evaporated milk, whole
172446|Soya milk
174832|Almond milk, unsweetened
171284|Yogurt, plain, whole milk
170886|Yogurt, plain, low fat
171304|Greek yogurt, plain, whole milk
170894|Greek yogurt, plain, fat free
170899|Cheddar cheese, slice|slice|slice (3/4 oz)
170853|Processed cheese slice|slice|slice (3/4 oz)
170845|Mozzarella cheese
173418|Cream cheese
170848|Parmesan cheese
168114|Cottage cheese, low fat
173424|Egg, boiled|egg|large
171287|Egg, whole, raw|egg|large
172183|Egg white, raw|egg white|large
172184|Egg yolk, raw|egg yolk|large
173423|Egg, fried|egg|large
172187|Egg, scrambled
172186|Egg, poached|egg|large
167575|Vanilla ice cream
# Chicken, meat, fish and tofu
171077|Chicken breast, skinless, raw
171534|Chicken breast, skinless, grilled
171477|Chicken breast, skinless, roasted
171140|Chicken breast, skinless, cooked, braised
171075|Chicken breast, with skin, roasted
173627|Chicken thigh, skinless, raw|thigh|thigh without skin
172388|Chicken thigh, skinless, roasted
172389|Chicken thigh, skinless, cooked, stewed
172385|Chicken thigh, with skin, raw|thigh|thigh with skin
173625|Chicken thigh, with skin, roasted
172376|Chicken drumstick, skinless, roasted
173630|Chicken wing, with skin, roasted
172395|Roast chicken, meat only
171116|Chicken mince, raw
171117|Chicken mince, cooked
170718|Chicken nuggets, fried|nugget|pieces
174516|Turkey breast, roasted
175304|Goat meat (mutton), roasted
175303|Goat meat (mutton), raw
172544|Lamb mince, cooked
174314|Roast lamb leg, lean
171793|Beef mince, 10% fat, cooked
171797|Beef mince, 20% fat, cooked
170641|Beef steak, tenderloin, grilled
168322|Bacon, fried
175167|Salmon, raw
175168|Salmon, cooked
171956|Cod, cooked
174198|Haddock, cooked
175120|Mackerel, cooked
173709|Tuna, canned in water, drained
173708|Tuna, canned in oil, drained
175139|Sardines, canned in oil, drained
171971|Prawns, cooked
174210|Prawns, raw
172475|Tofu, firm, raw
# Bread, grains and cereal
174924|Bread, white, sliced
174925|Bread, white, toasted
172688|Bread, wholemeal
172689|Bread, wholemeal, toasted
168013|Bread, multigrain
174915|Pitta bread, white|large pitta|pita, large (6-1/2" dia)
174916|Pitta bread, wholemeal|large pitta|pita, large (6-1/2" dia)
175037|Tortilla wrap, flour
174899|Bagel, plain|bagel|bagel
174987|Croissant, butter|croissant|croissant, medium
167939|Garlic bread
168877|Rice, white, raw
168878|Rice, white, cooked
169703|Rice, brown, raw
169704|Rice, brown, cooked
169737|Pasta, cooked
168919|Egg noodles, cooked
169700|Couscous, cooked
168874|Quinoa, raw
168917|Quinoa, cooked
173904|Oats, dry
173905|Oat porridge, made with water
169040|Weetabix|biscuit|biscuits (1 NLEA serving)
171646|Granola
# Vegetables and pulses
170457|Tomato, raw|tomato|medium whole (2-3/5" dia)
168409|Cucumber, raw, with peel
170393|Carrot, raw|carrot|medium
170394|Carrot, boiled
169145|Beetroot (chukandar), raw
169146|Beetroot (chukandar), boiled
169276|Radish (mooli), raw
169248|Lettuce, iceberg, raw
169247|Lettuce, romaine, raw
170000|Onion, raw
168462|Spinach, raw
168463|Spinach, boiled
169967|Broccoli, boiled
169986|Cauliflower, raw
170397|Cauliflower, boiled
169975|Cabbage, raw
170420|Peas, boiled
169141|Green beans, boiled
169251|Mushrooms, raw
169253|Mushrooms, fried
170108|Red pepper (capsicum), raw
170427|Green pepper (capsicum), raw
169988|Celery, raw
168390|Asparagus, boiled
168421|Kale, raw
169228|Aubergine, raw
168525|Sweetcorn, boiled
170026|Potato, raw, with skin
170438|Potato, boiled
168555|Mashed potato, with milk and butter
168482|Sweet potato (shakarkandi), raw
168484|Sweet potato (shakarkandi), boiled
168483|Sweet potato (shakarkandi), baked
173757|Chickpeas, boiled
173801|Chickpeas, canned, drained
173740|Kidney beans, boiled
173735|Black beans, boiled
172421|Lentils, boiled, plain
172436|Toor dal (arhar), raw
174256|Moong (green gram), raw
174284|Masoor dal (red lentils), raw
175182|Baked beans, canned
168411|Edamame beans, cooked
174289|Hummus
169094|Olives, black, canned
169096|Olives, green, pickled
# Snacks, sweets and fast food
169677|Potato crisps (potato chips), salted
170698|Chips (French fries), fried
167558|Tortilla chips, salted
167959|Popcorn, air-popped
167555|Pretzels, salted
170273|Dark chocolate, 70-85% cocoa
170272|Dark chocolate, 60-69% cocoa
170271|Dark chocolate, 45-59% cocoa
167587|Milk chocolate
171867|Marie biscuit|biscuit|cookie
172716|Chocolate chip cookie, shop-bought
167542|Granola bar|bar|bar (1 oz)
172758|Doughnut, glazed
172765|Blueberry muffin|medium muffin|medium
173292|Pizza, cheese, takeaway|slice|slice
170693|Hamburger, plain|burger|sandwich
170691|Cheeseburger, with ketchup and mustard|burger|item
170368|Grilled chicken burger, with lettuce, tomato and spread|burger|sandwich
170318|Crispy chicken burger, with lettuce and mayonnaise|burger|sandwich
172455|Falafel|falafel|patty (approx 2-1/4" dia)
# Drinks and the rest
171890|Black coffee, brewed
174852|Cola, regular
174850|Cola, diet
173210|Red Bull, energy drink|250 ml can|can 8.4 fl oz
168746|Beer, regular
173190|Red wine
174837|White wine
174815|Spirits: gin, rum, vodka, whisky (40%)
173180|Whey protein powder
173181|Soya protein powder
169230|Garlic, raw|clove|clove
169231|Ginger, raw
`

const NUTRIENTS = { 1008: 'kcal', 1003: 'p', 1005: 'c', 1004: 'f', 1079: 'fib' }

/** One CSV line of the USDA files: every field quoted, a quote inside doubled. */
const cells = line => [...line.matchAll(/"((?:[^"]|"")*)"/g)].map(m => m[1].replace(/""/g, '"'))
const rows = file => { const [head, ...rest] = readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).map(cells); return rest.map(r => Object.fromEntries(head.map((h, i) => [h, r[i]]))) }

const dir = process.argv[2]
if (!dir) { console.error('usage: node scripts/build-basic-foods.mjs <folder of the unzipped USDA CSV files>'); process.exit(2) }

const picks = PICKS.split('\n').filter(l => l && !l.startsWith('#')).map(l => { const [id, name, unit, portion, of] = l.split('|'); return { id, name, unit, portion, of: Number(of) || 1 } })
const ids = new Set(picks.map(p => p.id))
const described = new Map(rows(join(dir, 'food.csv')).map(r => [r.fdc_id, r.description]))
const per = new Map(), portions = new Map()
for (const r of rows(join(dir, 'food_nutrient.csv'))) if (ids.has(r.fdc_id) && NUTRIENTS[r.nutrient_id]) per.set(r.fdc_id, { ...per.get(r.fdc_id), [NUTRIENTS[r.nutrient_id]]: Number(r.amount) })
for (const r of rows(join(dir, 'food_portion.csv'))) if (ids.has(r.fdc_id)) portions.set(r.fdc_id, [...(portions.get(r.fdc_id) || []), r])

const r1 = n => Math.round(n * 10) / 10
const wrong = [], out = []
for (const { id, name, unit, portion, of } of picks) {
  const n = per.get(id)
  if (!described.has(id) || !n || ['kcal', 'p', 'c', 'f'].some(k => !Number.isFinite(n[k]))) { wrong.push(`${id} ${name}: not in the files`); continue }
  let serving = null
  if (unit) {
    const all = portions.get(id) || [], p = all.find(x => x.modifier === portion)
    if (!p) { wrong.push(`${id} ${name}: no portion "${portion}", only ${all.map(x => x.modifier).join(' | ')}`); continue }
    serving = [unit, r1(Number(p.gram_weight) / Number(p.amount) / of)]
  }
  out.push(`  [${id}, ${JSON.stringify(name)}, ${[r1(n.kcal), r1(n.p), r1(n.c), r1(n.f), Number.isFinite(n.fib) ? r1(n.fib) : 'null'].join(', ')}${serving ? `, ${JSON.stringify(serving[0])}, ${serving[1]}` : ''}], // ${described.get(id).replace(/\s*\(Includes foods for USDA.*$/, '')}`)
}
if (wrong.length) { console.error(wrong.join('\n')); process.exit(1) }

writeFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'api', 'basic-foods.js'), `// GENERATED by scripts/build-basic-foods.mjs. Do not edit: change PICKS there and run it again.
//
// Everyday basics for the food list (foods.js), which the Indian Nutrient Databank does not have. Source:
// U.S. Department of Agriculture, Agricultural Research Service, FoodData Central, SR Legacy (April 2018),
// fdc.nal.usda.gov, public domain (CC0 1.0). The first number is the food's FDC id; its USDA name is behind it.
// Per 100 g as named: kcal, protein, carbohydrate, fat, fibre; then the serving and its grams, if it has one.
const ROWS = [
${out.join('\n')}
];

// Plain foods neither of those has. Paneer: McCance and Widdowson's Composition of Foods Integrated Dataset 2021,
// Public Health England, Crown copyright, Open Government Licence v3.0. Without it "paneer" became cottage
// cheese, which has a third of the calories.
const UK_ROWS = [
  ["paneer", "Paneer, plain", 328, 26, 0.9, 25, 0], // Cheese, paneer
];

const food = src => ([id, name, kcal, p, c, f, fib, unit, g]) => ({
  id: src + ':' + id, name, src, per100: { kcal, p, c, f, fib }, ...(unit ? { serving: { unit, g } } : {}),
});
export const BASIC_FOODS = [...ROWS.map(food('fdc')), ...UK_ROWS.map(food('cofid'))];
`)
console.log(`${out.length} foods`)
