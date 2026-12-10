// Allergen tags for foods, worked out from the food's name (the food list has no allergen column).
//
// This is a safety net, not a guarantee: a dish name cannot show everything that went into the pot. So the
// rules lean broad (a name that might hold an allergen is tagged), and a meal plan is only ever a draft a
// trainer reads before it reaches anybody. The same words are used twice: to take foods out before an AI
// drafts meals, and to check the finished draft again.
//
// Closed list, the same as intake.js ALLERGENS minus "other" (which only the trainer sees).
export const TAGGED = ['gluten', 'dairy', 'nuts', 'eggs', 'shellfish', 'soy'];

const WORDS = {
  gluten: ['wheat', 'atta', 'roti', 'chapati', 'chapatti', 'phulka', 'paratha', 'parantha', 'naan', 'kulcha', 'puri', 'poori', 'bhatura',
    'maida', 'suji', 'sooji', 'semolina', 'rava', 'upma', 'dalia', 'daliya', 'bulgur', 'barley', 'rye', 'pasta', 'macaroni', 'noodle',
    'spaghetti', 'bread', 'toast', 'bun', 'pav', 'biscuit', 'cookie', 'cake', 'pastry', 'pizza', 'burger', 'sandwich', 'cracker', 'cereal',
    'cornflake', 'muesli', 'oats', 'seitan', 'samosa', 'kachori', 'khakhra', 'thepla', 'sevai', 'vermicelli', 'couscous', 'cutlet', 'wrap',
    'tortilla', 'dosa wheat', 'halwa', 'rusk', 'papdi', 'mathri', 'namkeen', 'sev'],
  dairy: ['milk', 'curd', 'dahi', 'yogurt', 'yoghurt', 'paneer', 'ghee', 'butter', 'cheese', 'cream', 'malai', 'khoa', 'khoya', 'mawa', 'lassi',
    'raita', 'chaas', 'chaach', 'buttermilk', 'kheer', 'payasam', 'rabri', 'rabdi', 'basundi', 'whey', 'casein', 'custard', 'ice cream', 'kulfi',
    'rasgulla', 'rasmalai', 'gulab jamun', 'burfi', 'barfi', 'peda', 'shrikhand', 'kadhi', 'makhani', 'korma', 'shahi', 'tikka masala',
    'milkshake', 'latte', 'cappuccino', 'chhena', 'chenna', 'cottage'],
  nuts: ['almond', 'badam', 'cashew', 'kaju', 'peanut', 'groundnut', 'moongfali', 'walnut', 'akhrot', 'pistachio', 'pista', 'hazelnut',
    'pecan', 'macadamia', 'brazil nut', 'pine nut', 'chilgoza', 'nut', 'nutella', 'marzipan', 'praline', 'chikki', 'korma'],
  eggs: ['egg', 'anda', 'omelette', 'omelet', 'bhurji egg', 'mayonnaise', 'mayo', 'meringue', 'custard', 'quiche', 'frittata'],
  shellfish: ['prawn', 'shrimp', 'crab', 'lobster', 'shellfish', 'mussel', 'oyster', 'clam', 'squid', 'calamari', 'scallop', 'crayfish', 'jhinga'],
  soy: ['soy', 'soya', 'tofu', 'edamame', 'tempeh', 'miso', 'soybean', 'soy chunk', 'nutrela', 'natto', 'tamari', 'teriyaki']
};

// Whole-word match on the lowercase name, so "nut" does not catch "coconut" or "nutmeg" and "egg" does not catch
// "eggplant" (which is brinjal, and safe). A word with a space is matched as a phrase.
const RULES = Object.fromEntries(Object.entries(WORDS).map(([k, list]) => [k, new RegExp(`(^|[^a-z])(${[...new Set(list)].map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(s|es)?($|[^a-z])`, 'i')]));
const SAFE_PHRASES = /\b(eggplant|egg plant|coconut milk|almond milk|soy milk|oat milk|peanut-free|gluten[- ]free|dairy[- ]free|butternut|nutmeg|buckwheat|water chestnut)\b/gi;

/** The allergens a food's name points to: a subset of TAGGED. */
export function allergensOf(name) {
  const n = String(name || '').toLowerCase().replace(SAFE_PHRASES, ' ');
  return TAGGED.filter(a => RULES[a].test(n));
}

/** Allergies a person ticked that have a rule here ("other" has none and stays with the trainer). */
export const checkable = allergies => (Array.isArray(allergies) ? allergies : []).filter(a => TAGGED.includes(a));

/** The foods with none of the ticked allergens: used before an AI drafts meals. */
export function withoutAllergens(foods, allergies) {
  const a = checkable(allergies);
  if (!a.length) return Array.isArray(foods) ? foods.slice() : [];
  return (Array.isArray(foods) ? foods : []).filter(f => !allergensOf(f && f.name).some(t => a.includes(t)));
}

/** Names in a finished draft that carry a ticked allergen: [{ name, allergens }]. Checked again after the AI. */
export function allergenHits(names, allergies) {
  const a = checkable(allergies);
  const out = [];
  if (!a.length) return out;
  for (const name of Array.isArray(names) ? names : []) {
    const hit = allergensOf(name).filter(t => a.includes(t));
    if (hit.length) out.push({ name: String(name), allergens: hit });
  }
  return out;
}
