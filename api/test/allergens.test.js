import { test } from 'node:test';
import assert from 'node:assert/strict';
import { otherWords } from '../foods.js';
import { typedAllergens, allergensOf, withoutAllergens, allergenHits, checkable, TAGGED } from '../allergens.js';
import { ALLERGIES as ALLERGENS } from '../setup.js';

test('every checkable allergen is one the intake can tick', () => {
  for (const a of TAGGED) assert.ok(ALLERGENS.includes(a), a);
});

test('common Indian dishes carry the right tags', () => {
  assert.deepEqual(allergensOf('Aloo paratha'), ['gluten']);
  assert.ok(allergensOf('Paneer bhurji').includes('dairy'));
  assert.deepEqual(allergensOf('Egg bhurji'), ['eggs']);
  assert.deepEqual(allergensOf('Prawn curry'), ['shellfish']);
  assert.ok(allergensOf('Tofu curry').includes('soy'));
  assert.deepEqual(allergensOf('Kaju katli'), ['nuts']);
  assert.deepEqual(allergensOf('Cheese sandwich').sort(), ['dairy', 'gluten']);
  assert.deepEqual(allergensOf('Rajma chawal'), []);
  assert.deepEqual(allergensOf('Moong dal'), []);
});

// The audit's H10 and what the real food list (1,203 names) turned up: each of these used to be let through.
const MUST = {
  soy: ['Soy milk', 'Soya milk', 'Soyabean curry', 'Soybeans, raw', 'Gobi manchurian', 'Vegetable chowmein', 'Chilli chicken'],
  nuts: ['Almond milk', 'Almond Milk', 'Badam milk', 'Cashewnuts', 'Groundnuts', 'Peanut butter', 'Vegetable korma', 'Besan ladoo', 'Navratan pulao', 'Kaju-badam mix'],
  gluten: ['Chhole bhature', 'Wheatflour', 'Seviyan', 'Seviyan kheer', 'Puranpoli', 'Sheera', 'Milkcake', 'Pancake', 'Chicken lasagne', 'Fettuccine with spinach sauce', 'Dal dhokli', 'Lemon tart', 'White sauce (thin)', 'Spring roll', 'Fish finger', 'Oat milk', 'Oatmeal porridge', 'Bournvita', 'Soy sauce', 'Buckwheat roti'],
  dairy: ['Mishti doi', 'Milkcake', 'Mysore pak', 'Phirni', 'Thandai', 'Chum chum', 'Lemon souffle', 'White sauce (thin)', 'Hot tea (Garam Chai)', 'Creamy chicken', 'Dahi vada', 'Tandoori chicken', 'Chicken yakhni', 'Butterscotch', 'Crème brûlée'],
  eggs: ['Pancake', 'Lemon souffle', 'Pavlova', 'Chocolate eclairs', 'Orange gateau', 'Tartare sauce', 'Thousand island dressing', 'Anda curry', 'Mayonnaise'],
  shellfish: ['Jhinga curry', 'Chingri malai curry', 'Seafood paella', 'Crabs, boiled']
};
for (const [a, names] of Object.entries(MUST)) {
  test(`H10: ${a} is never missed in these`, () => { for (const n of names) assert.ok(allergensOf(n).includes(a), n + ' has ' + a + ', got ' + allergensOf(n)); });
}

test('look-alikes are not caught', () => {
  assert.deepEqual(allergensOf('Eggplant bharta'), [], 'brinjal is not egg');
  assert.deepEqual(allergensOf('Coconut chutney'), []);
  assert.deepEqual(allergensOf('Coconut milk'), []);
  assert.deepEqual(allergensOf('Butternut squash soup'), []);
  assert.deepEqual(allergensOf('Buckwheat, groats'), []);
  assert.deepEqual(allergensOf('Goat curry'), [], 'goat is not oat');
  assert.deepEqual(allergensOf('Tamarind rasam'), [], 'tamarind is not tamari');
  assert.deepEqual(allergensOf('Nutmeg, ground'), []);
  assert.deepEqual(allergensOf('Almond milk'), ['nuts'], 'nuts, and not dairy');
  assert.deepEqual(allergensOf('Soy milk'), ['soy'], 'soy, and not dairy');
  assert.ok(!allergensOf('Peanut-free bar').includes('nuts'));
  assert.ok(!allergensOf('Dairy-free curry').includes('dairy'));
  assert.ok(allergensOf('Nut-free milk cake').includes('dairy'), '"free" of one thing says nothing of another');
  assert.deepEqual(allergensOf(''), []);
  assert.deepEqual(allergensOf(null), []);
});

test('withoutAllergens takes foods out before the AI sees them', () => {
  const foods = [{ name: 'Moong dal' }, { name: 'Paneer tikka' }, { name: 'Roti' }, { name: 'Egg curry' }];
  assert.deepEqual(withoutAllergens(foods, ['dairy', 'gluten']).map(f => f.name), ['Moong dal', 'Egg curry']);
  assert.equal(withoutAllergens(foods, []).length, 4);
  assert.equal(withoutAllergens(foods, ['other']).length, 4, '"other" is for the trainer');
  assert.notEqual(withoutAllergens(foods, []), foods, 'a copy');
});

test('allergenHits checks the finished draft', () => {
  assert.deepEqual(allergenHits(['Moong dal', 'Paneer tikka', 'Peanut chikki'], ['dairy', 'nuts']),
    [{ name: 'Paneer tikka', allergens: ['dairy'] }, { name: 'Peanut chikki', allergens: ['nuts'] }]);
  assert.deepEqual(allergenHits(['Moong dal'], ['dairy']), []);
  assert.deepEqual(allergenHits(null, ['dairy']), []);
  assert.deepEqual(checkable(['dairy', 'other', 'x']), ['dairy']);
});

test('typed allergies: split, cleaned, and looked for under their other names', () => {
  const hits = (note, name) => typedAllergens(note, otherWords).filter(t => t.test(name)).map(t => t.label);
  assert.deepEqual(typedAllergens("I'm allergic to sesame, Mushrooms and kiwi").map(t => t.label), ['sesame', 'mushrooms', 'kiwi']);
  assert.deepEqual(hits('sesame, mushrooms and kiwi', 'Til ladoo'), ['sesame']);
  assert.deepEqual(hits('sesame', 'Tilapia fry'), []);
  assert.deepEqual(hits('mushrooms', 'Mushroom soup'), ['mushrooms']);
  assert.deepEqual(hits('fish', 'Pomfret curry'), ['fish']); assert.deepEqual(hits('fish', 'Machli fry'), ['fish']);
  assert.deepEqual(hits('potatoes', 'Aloo gobi'), ['potatoes']); assert.deepEqual(hits('strawberries', 'Strawberry shake'), ['strawberries']); assert.deepEqual(hits('strawberry', 'Strawberries'), ['strawberry']);
  assert.deepEqual(hits('peanuts', 'Groundnut chutney'), ['peanuts']); assert.deepEqual(hits('milk', 'Paneer tikka'), ['milk']);
  assert.deepEqual(hits('corn', 'Cornflour pudding'), ['corn']); assert.deepEqual(hits('kiwi', 'Dal makhani'), []);
  assert.deepEqual(typedAllergens(''), []); assert.deepEqual(typedAllergens(null), []); assert.deepEqual(typedAllergens('a, (*), []'), []);
  assert.ok(typedAllergens('x('.repeat(500)).length <= 12);
});
