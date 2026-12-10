import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allergensOf, withoutAllergens, allergenHits, checkable, TAGGED } from '../allergens.js';
import { ALLERGENS } from '../intake.js';

test('every checkable allergen is one the intake can tick', () => {
  for (const a of TAGGED) assert.ok(ALLERGENS.includes(a), a);
});

test('common Indian dishes carry the right tags', () => {
  assert.deepEqual(allergensOf('Aloo paratha'), ['gluten']);
  assert.deepEqual(allergensOf('Paneer butter masala'), ['dairy']);
  assert.deepEqual(allergensOf('Dal makhani'), ['dairy']);
  assert.deepEqual(allergensOf('Egg bhurji'), ['eggs']);
  assert.deepEqual(allergensOf('Prawn curry'), ['shellfish']);
  assert.deepEqual(allergensOf('Tofu stir fry'), ['soy']);
  assert.deepEqual(allergensOf('Kaju katli'), ['nuts']);
  assert.deepEqual(allergensOf('Cheese sandwich').sort(), ['dairy', 'gluten']);
  assert.deepEqual(allergensOf('Rajma chawal'), []);
  assert.deepEqual(allergensOf('Moong dal'), []);
});

test('look-alikes are not caught', () => {
  assert.deepEqual(allergensOf('Eggplant bharta'), [], 'brinjal is not egg');
  assert.deepEqual(allergensOf('Coconut chutney'), []);
  assert.deepEqual(allergensOf('Butternut squash soup'), []);
  assert.deepEqual(allergensOf('Buckwheat roti').includes('gluten'), true, 'roti still says gluten, to be safe');
  assert.deepEqual(allergensOf('Almond milk'), [], 'a plant milk is not dairy and the almond word is in the safe list');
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
