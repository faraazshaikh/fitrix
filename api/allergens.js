// Allergen tags for foods, worked out from the food's name (the food list has no allergen column).
//
// This is a safety net, not a guarantee: a dish name cannot show everything that went into the pot. So the
// rules lean broad (a name that might hold an allergen is tagged), and a meal plan is only ever a draft a
// trainer reads before it reaches anybody. The same words are used twice: to take foods out before an AI
// drafts meals, and to check the finished draft again.
//
// Closed list, the same as intake.js ALLERGENS minus "other" (which only the trainer sees).
export const TAGGED = ['gluten', 'dairy', 'nuts', 'eggs', 'shellfish', 'soy'];

// Words that start a name's word, so "cashew" also finds "cashewnuts" and "wheat" finds "wheatflour".
const WORDS = {
  gluten: ['wheat', 'atta', 'roti', 'chapati', 'chapatti', 'phulka', 'paratha', 'parantha', 'parotta', 'naan', 'kulcha', 'puri', 'poori', 'pani puri',
    'bhatur', 'bhature', 'maida', 'suji', 'sooji', 'semolina', 'rava', 'rawa', 'sheera', 'shira', 'kesari bath', 'upma', 'dalia', 'daliya', 'bulgur', 'barley', 'jau', 'rye',
    'malt', 'bournvita', 'horlicks', 'boost', 'beer', 'pasta', 'macaroni', 'penne', 'fettuccin', 'lasagn', 'ravioli', 'noodle', 'chowmein', 'chow mein', 'hakka',
    'talaumein', 'spaghetti', 'minestrone', 'bread', 'loaf', 'toast', 'bun', 'pav', 'baguette', 'crouton', 'biscuit', 'cookie', 'cake', 'pancake', 'waffle', 'crepe', 'pastry', 'pie',
    'tart', 'flan', 'puff', 'patties', 'patty', 'eclair', 'choux', 'aigrette', 'gateau', 'swiss roll', 'coconut finger', 'melting moments', 'nankhatai', 'pudding', 'trifle', 'triffle', 'charlotte',
    'crumb', 'crumble', 'pizza', 'burger', 'hamburger', 'cheeseburger', 'sandwich', 'cracker', 'cereal', 'cornflake', 'muesli', 'granola', 'oat', 'seitan', 'samosa', 'kachori', 'khakhra', 'thepla', 'sevai',
    'sevia', 'seviya', 'sewai', 'semiya', 'vermicelli', 'couscous', 'cutlet', 'wrap', 'spring roll', 'momo', 'dumpling', 'wonton', 'tortilla', 'halwa', 'rusk', 'papdi', 'mathri',
    'namak para', 'shakar para', 'namkeen', 'sev', 'gujia', 'gunjia', 'ghujia', 'lavang latika', 'mal pua', 'malpua', 'puran poli', 'puranpoli', 'poli', 'holige', 'obbattu', 'modak', 'jalebi', 'balushahi',
    'imarti', 'dhokli', 'handvo', 'muthia', 'souffle', 'au gratin', 'white sauce', 'brown sauce', 'mushroom sauce', 'mustard sauce', 'cream soup', 'creamed', 'creamy', 'soy sauce', 'soya sauce', 'french onion', 'meat ball', 'meatball', 'sattu',
    'manchurian', 'schezwan', 'szechuan', 'teriyaki', 'chilli chicken', 'sweet and sour', 'hot and sour', 'chinese', 'stir fry', 'fish finger', 'crispy', 'batter', 'fried fish', 'fish orly', 'fritter',
    'shepherd', 'sausage', 'poshtik', 'paushtik', 'shishu', 'infant', 'hing', 'worcestershire', 'yeast extract', 'marmite', 'khichda', 'haleem', 'bagel', 'croissant', 'pita', 'pitta', 'muffin', 'doughnut', 'donut', 'weetabix', 'nugget', 'pretzel', 'burrito', 'falafel'],
  dairy: ['milk', 'doodh', 'curd', 'dahi', 'doi', 'yogurt', 'yoghurt', 'paneer', 'paaner', 'chaman', 'ghee', 'butter', 'cheese', 'cream', 'creme', 'malai', 'creamy', 'creamed', 'french onion', 'gatte', 'putharekulu', 'khoa', 'khoya', 'mawa', 'lassi',
    'raita', 'pachadi', 'chaas', 'chaach', 'chhaas', 'kheer', 'phirni', 'firni', 'payasam', 'rabri', 'rabdi', 'basundi', 'whey', 'casein', 'custard', 'kulfi', 'thandai',
    'rasgulla', 'rasogulla', 'rosogolla', 'rasmalai', 'ras malai', 'gulab jamun', 'burfi', 'barfi', 'peda', 'sandesh', 'chum chum', 'cham cham', 'rajbhog', 'rajbogh', 'rasbhari', 'dil bahar', 'shrikhand',
    'kadhi', 'makhan', 'makhni', 'korma', 'kurma', 'shahi', 'navratan', 'tikka', 'tandoori', 'yakhni', 'yakhani', 'roghan josh', 'rogan josh', 'gushtaba', 'musallam', 'kofta', 'biryani', 'biriyani', 'afghani', 'handi',
    'hariyali', 'boti', 'latte', 'cappuccino', 'coffee', 'chai', 'hot tea', 'cocoa', 'chocolate', 'chhena', 'chenna', 'cottage', 'halwa', 'sheera', 'shira', 'kesari', 'mysore pak', 'ladoo', 'laddu', 'laddoo', 'ladu',
    'souffle', 'mousse', 'pudding', 'cake', 'pancake', 'waffle', 'pastry', 'pie', 'tart', 'flan', 'eclair', 'choux', 'gateau', 'charlotte', 'trifle', 'triffle', 'biscuit', 'cookie', 'puff', 'patties', 'coconut finger',
    'melting moments', 'crumble', 'crumb', 'fool', 'whip', 'sunday', 'sundae', 'alaska', 'glace icing', 'frosting', 'butterscotch', 'au gratin', 'white sauce', 'mushroom sauce', 'mustard sauce', 'pizza', 'burger', 'hamburger',
    'lasagn', 'penne', 'fettuccin', 'shepherd', 'caesar', 'ranch', 'gujia', 'gunjia', 'ghujia', 'mal pua', 'malpua', 'modak', 'puran poli', 'puranpoli', 'naan', 'bhatur', 'bhature', 'dhokla', 'handvo', 'mishti',
    'bournvita', 'horlicks', 'boost', 'margarine', 'croissant', 'muffin', 'doughnut', 'donut', 'ala king', 'fricassee', 'meethe chawal', 'sweet rice', 'ice-cream', 'consomme royale', 'porridge', 'delight', 'pav bhaji', 'moti mahal'],
  nuts: ['almond', 'badam', 'cashew', 'kaju', 'peanut', 'groundnut', 'ground nut', 'moongfali', 'mungfali', 'moongphali', 'singdana', 'shengdana', 'walnut', 'waldroff', 'waldorf', 'akhrot', 'pistachio', 'pista', 'hazelnut',
    'pecan', 'macadamia', 'brazil nut', 'pine nut', 'chilgoza', 'nut', 'mixed nut', 'dry fruit', 'dryfruit', 'nutella', 'marzipan', 'praline', 'chikki', 'korma', 'kurma', 'shahi', 'navratan', 'kofta', 'makhan', 'makhni',
    'musallam', 'satay', 'thandai', 'barfi', 'burfi', 'ladoo', 'laddu', 'laddoo', 'ladu', 'kheer', 'phirni', 'firni', 'halwa', 'kulfi', 'rasmalai', 'gujia', 'gunjia', 'ghujia', 'granola', 'muesli', 'kehwa', 'kahwa',
    'chivda', 'chiwda', 'chevdo', 'namkeen', 'poshtik', 'paushtik', 'shishu', 'infant', 'kesari', 'sheera', 'shira', 'payasam', 'baklava', 'pesto', 'gunpowder', 'gun powder', 'dil bahar', 'rajbhog', 'rajbogh', 'puliyodharai', 'puliyogare',
    'pulihora', 'gravy', 'poha', 'sabudana', 'sago', 'butterscotch', 'fruit cake', 'brownie'],
  eggs: ['egg', 'anda', 'omelette', 'omelet', 'mayonnaise', 'mayo', 'meringue', 'pavlova', 'custard', 'quiche', 'frittata', 'souffle', 'mousse', 'cake', 'pancake', 'waffle', 'crepe', 'pastry', 'pudding', 'trifle', 'triffle', 'gateau',
    'eclair', 'choux', 'swiss roll', 'charlotte', 'tart', 'pie', 'flan', 'puff', 'alaska', 'aigrette', 'ducheese', 'duchess', 'coconut finger', 'melting moments', 'cookie', 'biscuit', 'brownie', 'icing', 'frosting', 'noodle', 'chowmein', 'chow mein', 'fettuccin', 'lasagn', 'fried rice', 'fish finger',
    'fried fish', 'fish orly', 'crispy', 'batter', 'cutlet', 'thousand island', 'tartare', 'tartar', 'caesar', 'russian salad', 'coleslaw', 'cole slaw', 'hawain', 'hawaiian salad', 'waldroff', 'waldorf', 'consomme', 'manchurian', 'chilli chicken', 'nargisi', 'nougat', 'marshmallow', 'ice cream',
    'whip', 'kebab', 'meat ball', 'meatball', 'croissant', 'muffin', 'doughnut', 'donut', 'hot and sour', 'corn soup', 'talaumein', 'spring roll', 'parotta', 'naan'],
  shellfish: ['prawn', 'shrimp', 'crab', 'lobster', 'shellfish', 'mussel', 'oyster', 'clam', 'squid', 'calamari', 'scallop', 'crayfish', 'cockle', 'jhinga', 'jheenga', 'kolambi', 'chingri', 'kekda', 'seafood', 'sea food', 'paella', 'balachaung'],
  soy: ['soy', 'shoyu', 'tofu', 'edamame', 'tempeh', 'miso', 'nutrela', 'nutri nugget', 'meal maker', 'natto', 'tamari', 'teriyaki', 'manchurian', 'schezwan', 'szechuan', 'chowmein', 'chow mein', 'hakka', 'chinese',
    'chilli chicken', 'sweet and sour', 'hot and sour', 'fried rice', 'stir fry', 'talaumein', 'spring roll', 'noodle', 'worcestershire', 'lecithin', 'vegetable protein', 'tvp', 'margarine', 'mock duck']
};
// Short words that begin other, harmless ones ("nut" and "nutmeg", "sev" and "seven", "pie" and "piece"): whole words only.
const WHOLE = new Set(['nut', 'sev', 'pie', 'tart', 'bun', 'rye', 'poli', 'pav', 'jau', 'hing', 'wrap', 'puff', 'fool', 'whip', 'doi', 'oat', 'malt', 'boost', 'beer', 'cake', 'crumb', 'crab', 'clam', 'puri', 'atta', 'roti',
  'anda', 'miso', 'ranch', 'cream', 'butter', 'egg', 'loaf', 'infant', 'handi', 'boti', 'chai', 'momo', 'bread', 'tartar', 'patty', 'mayo', 'cereal', 'sago', 'gravy', 'delight', 'poha', 'icing', 'tamari', 'pita']);
// Compounds whose second half is the allergen: "milkcake", "cheesecake", "oatmeal", "butterscotch".
const JOINED = { gluten: /(wheat|\boatmeal|cake|bread)/, dairy: /(milk|cheese|butter)/, eggs: /(cheese|short|milk)cake/, nuts: /[a-z]nuts?\b/ };

// What a name says that is NOT the allergen it looks like, taken out for that allergen only. "Almond milk" has no
// dairy but is nuts; "soy milk" is soy. A "free" name loses only the word it is free of.
const NOT = {
  gluten: /\b(gluten[- ]free|buckwheat|breadfruit|pancake syrup|soy(a|bean)?[- ]?(milk|chunks?|protein)|soyabean)\b/g,
  dairy: /\b((dairy|milk|lactose)[- ]free|(coconut|almond|badam|soy|soya|oat|rice|cashew|hemp)[- ]milk|milk of coconut|(nariyal|narial) ke doodh|(peanut|almond|cashew|nut)[- ]butter|butter ?beans?|butternut( squash)?|butter ?fruit|coconut cream|cream of tartar|cream crackers?|cocoa butter)\b/g,
  nuts: /\b((nut|peanut)[- ]free|coconuts?|nutmeg|butternut( squash)?|water ?chestnuts?|doughnuts?|donuts?|sago palm)\b/g,
  eggs: /\b(egg[- ]?(free|less)|eggplants?|egg plants?|rice noodles?|rice cakes?|fish cakes?|milk ?cake)\b/g,
  shellfish: /\b(oyster mushrooms?|crab ?apples?)\b/g,
  soy: /\bsoy[- ]free\b/g
};

const esc = w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '[ -]+');
const RULES = Object.fromEntries(Object.entries(WORDS).map(([k, list]) => {
  const whole = list.filter(w => WHOLE.has(w)).map(esc), start = list.filter(w => !WHOLE.has(w)).map(esc);
  return [k, new RegExp(`(^|[^a-z])((${whole.join('|') || '(?!)'})(s|es)?($|[^a-z])|(${start.join('|')}))`)];
}));

/** The allergens a food's name points to: a subset of TAGGED. */
export function allergensOf(name) {
  const n = String(name || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  return TAGGED.filter(a => { const x = n.replace(NOT[a], ' '); return RULES[a].test(x) || !!(JOINED[a] && JOINED[a].test(x)); });
}

// Allergies people type that a food's name often hides (the setup's "Something else").
const HIDES = {
  fish: ['machli', 'machhli', 'macher', 'maach', 'meen', 'pomfret', 'rohu', 'hilsa', 'ilish', 'surmai', 'bangda', 'mackerel', 'salmon', 'tuna', 'sardine', 'cod', 'anchovy', 'haddock', 'trout', 'basa', 'bhetki', 'katla', 'worcestershire'],
  sesame: ['til', 'tilgul', 'tahini', 'gingelly', 'hummus', 'houmous', 'gajak'],
  mustard: ['sarson', 'rai', 'kasundi'],
  seafood: ['fish', 'machli', 'machhli', 'pomfret', 'rohu', 'hilsa', 'surmai', 'mackerel', 'salmon', 'tuna', 'sardine', 'anchovy'],
  celery: ['celeriac', 'ajmod'],
  mushroom: ['khumb', 'dhingri'],
  chickpea: ['chana', 'channa', 'chole', 'besan', 'gram flour', 'hummus', 'houmous'],
};
// One of the ticked ones, typed instead.
const TYPED_TAG = { nut: 'nuts', 'tree nut': 'nuts', peanut: 'nuts', milk: 'dairy', lactose: 'dairy', dairy: 'dairy', cheese: 'dairy', egg: 'eggs', wheat: 'gluten', gluten: 'gluten', soy: 'soy', soya: 'soy', shellfish: 'shellfish', prawn: 'shellfish', seafood: 'shellfish' };
const single = w => (w.length > 4 && /(oes|shes|ches|ies)$/.test(w) ? (w.endsWith('ies') ? w.slice(0, -3) + 'y' : w.slice(0, -2)) : w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);

/**
 * What someone typed under "Something else", as rules a food's name can be checked with: [{ label, test }].
 * Split at commas, "and" and new lines; the usual other words for it count too. A word it does not know
 * is looked for as typed, so the app keeps saying to check the label.
 */
export function typedAllergens(note, otherWords = () => []) {
  const out = [];
  for (const part of String(note || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').split(/[,;/&+.\n]|\band\b|\bor\b/)) {
    const label = part.replace(/\b(i am|i'm|im|allergic to|allergy|allergies|intolerant to|intolerance|all|any)\b/g, ' ').replace(/[^\p{L}\p{N} -]/gu, ' ').replace(/\s+/g, ' ').trim();
    if (label.length < 3 || out.length >= 12 || out.some(o => o.label === label)) continue;
    const w = single(label), all = [...(HIDES[w] || []), ...otherWords(w)];
    // The word itself also starts longer ones ("corn" in "cornflour"); a short other word stands alone ("til").
    const own = w.endsWith('y') ? esc(w.slice(0, -1)) + '(y|ies)' : esc(w), rest = all.map(x => (x.length < 5 ? esc(x) + '(s|es)?(?!\\p{L})' : esc(x)));
    const re = new RegExp(`(^|[^\\p{L}])(${[own, ...rest].join('|')})`, 'u'), tag = TYPED_TAG[w];
    out.push({ label, test: name => re.test(String(name || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')) || (!!tag && allergensOf(name).includes(tag)) });
  }
  return out;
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
