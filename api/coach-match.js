// Foods a model named, matched to the food list: the second question of "What did you eat?" and of a change
// to My diet. The model only picks a number from the choices it is given; the food and its calories are the
// list's.
import { askModel } from './coach-gate.js';
import { PICK_SYSTEM, choicesFor, pickPrompt, readPicks, settle } from './coach-meal.js';

const PICK_MS = 40000;
const SECOND_MS = 30000;

/** `foods` as readNames gives them. One { said, food, qty, unit, ... } for each, food null where the list has none. */
export async function matchFoods(g, uid, foods, lists, until) {
  const rows = foods.map(food => ({ food, choices: choicesFor(food, lists) }));
  const open = rows.filter(r => r.choices.length);
  let picks = null;
  if (open.length) {
    const r = await askModel(g, uid, { system: PICK_SYSTEM, prompt: pickPrompt(open), brief: true }, Math.min(until, Date.now() + PICK_MS));
    if (r.text) picks = readPicks(r.text, open);
    // Asked without thinking it is quick (2 seconds, not 35) and gives up too soon on a food that has only
    // a near match. So it thinks about those, and those alone.
    const left = picks ? open.filter((_, i) => !picks[i] || !picks[i].food) : [];
    if (left.length) {
      const again = await askModel(g, uid, { system: PICK_SYSTEM, prompt: pickPrompt(left) }, Math.min(until, Date.now() + SECOND_MS));
      if (again.text) readPicks(again.text, left).forEach((p, i) => { if (p && p.food) picks[open.indexOf(left[i])] = p; });
    }
  }
  const settled = new Map(settle(open, picks).map((x, i) => [open[i].food, x]));
  return foods.map(f => settled.get(f) || { said: f.name, food: null });
}
