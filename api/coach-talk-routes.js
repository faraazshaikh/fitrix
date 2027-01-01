// The routes behind the one Coach chat (coach-talk.js holds the rules), wired like the meal's. The order of
// trust is the same: their words are screened for a crisis before any model sees them, the model only names
// what to change, and nothing changes here without a tap (POST /api/coach/diet/apply).
import * as cfgStore from './coach/config.js';
import { gate as coachGate, askModel } from './coach-gate.js';
import { coachOf, keepSafe } from './coach-checkin-routes.js';
import { matchFoods } from './coach-match.js';
import { MEAL_VERSION } from './coach-meal.js';
import { crisisScreen, CRISIS_MESSAGE } from './crisis-core.js';
import { FLAG_SAY } from './coach-checkin.js';
import { dietItems } from './diet.js';
import { ANSWER_SYSTEM, answerPrompt, readAnswer, readEarlier } from './coach-answer.js';
import {
  DIET_LINES, DIET_SYSTEM, SORT_SYSTEM, TALK_SENDS, TALK_VERSION, TARGET_SAY, applySteps, dietPrompt, dietSay, guard, readDiet, readProposed, readSort, sortPrompt, stepsFor,
} from './coach-talk.js';

export const DAILY_TALKS = 150;
const MAX_TEXT = 1000;
const ALL_MS = 100000;     // the proxy in front gives up at 120 seconds
const SORT_MS = 20000;

export function talkRoutes({ json, readBody, readSession, loadDiary, saveDiary, listsFor, lookup, cardFor, dietFor, factsFor, serverToday = () => new Date().toISOString().slice(0, 10) }) {
  const busy = new Set();
  const write = (uid, change) => { const doc = loadDiary(uid); change(coachOf(doc), doc); saveDiary(uid, doc); };
  const gate = (uid, co, { consent = true } = {}) => coachGate(uid, { yes: consent ? co.talkConsent || null : false, version: TALK_VERSION, sends: TALK_SENDS, what: 'this' });
  const refuse = (res, g) => json(res, g.status, { error: g.error, code: g.code, ...(g.ask ? { ask: g.ask } : {}) });
  function crisis(res, uid) {
    try { write(uid, co => keepSafe(co, 'crisis', serverToday())); } catch (e) { console.error('coach talk: a crisis answer could not be recorded for', uid, e.message); }
    return json(res, 200, { say: CRISIS_MESSAGE, crisis: true, wants: [] });
  }
  // One turn: signed in, screened, one at a time, allowed, and within the day's limit. `run` answers.
  const turn = kind => run => async (req, res) => {
    const user = readSession(req);
    if (!user) return json(res, 401, { error: 'not signed in' });
    const body = await readBody(req) || {}, text = typeof body.text === 'string' ? body.text.trim() : '';
    if (crisisScreen(text)) return crisis(res, user.id);
    if (!text) return json(res, 400, { error: 'say something first', code: 'text' });
    if (text.length > MAX_TEXT) return json(res, 400, { error: `keep it under ${MAX_TEXT} characters`, code: 'text' });
    if (busy.has(user.id)) return json(res, 409, { error: 'Coach is still answering', code: 'busy' });
    busy.add(user.id);
    const startedAt = Date.now();
    const log = (outcome, detail = null) => cfgStore.logJob({ at: new Date().toISOString(), uid: user.id, kind, trigger: 'manual', outcome, errorClass: outcome === 'ready' ? null : 'provider', ms: Date.now() - startedAt, detail });
    try {
      const doc = loadDiary(user.id), co = coachOf(doc), g = gate(user.id, co);
      if (g.error) return refuse(res, g);
      const day = serverToday(), n = co.talksDay && co.talksDay.d === day ? co.talksDay.n : 0;
      if (n >= DAILY_TALKS) return json(res, 429, { error: 'that is enough Coach for today', code: 'cap' });
      write(user.id, c => { c.talksDay = { d: day, n: n + 1 }; });
      await run({ res, user, body, text, doc, g, log, day, until: startedAt + ALL_MS });
    } catch (e) {
      if (e.code === 'damaged') throw e;
      console.error('coach talk: failed for', user.id, e.message);
      json(res, 500, { error: 'Coach could not answer', code: 'error' });
    } finally { busy.delete(user.id); }
  };
  // Asks until the answer is usable, twice at most. Returns it, or null after it has answered the request itself.
  async function ask({ res, user, g, log, day, until }, system, prompt, read, ms = ALL_MS) {
    let failed = null, wrong = [];
    for (let i = 0; i < 2; i++) {
      const r = await askModel(g, user.id, { system, prompt: typeof prompt === 'function' ? prompt(wrong) : prompt, brief: true }, Math.min(until, Date.now() + ms));
      if (r.error) { failed = { detail: r.detail || r.error, late: r.error === 'timed out', flag: failed && failed.flag }; break; }
      const v = read(r.text, i === 1);
      wrong = v.wrong || [];
      if (v.redFlag === 'crisis') { log('ready'); crisis(res, user.id); return null; }
      if (v.redFlag) write(user.id, c => keepSafe(c, v.redFlag, day));
      if (v.ok) return v;
      failed = { detail: wrong.length ? 'numbers of its own' : 'not the JSON that was asked for', flag: v.redFlag || (failed && failed.flag) };
    }
    log('failed', failed.detail);
    json(res, 502, { error: (failed.flag ? FLAG_SAY[failed.flag] + ' ' : '') + (failed.late ? 'Coach took too long. Try again.' : 'Coach could not work that out. Try again, or say it another way.'), code: 'provider' });
    return null;
  }

  return {
    // What do they want? The app then takes each want to the right place.
    'POST /api/coach/talk': turn('talk')(async t => {
      const v = await ask(t, SORT_SYSTEM, sortPrompt({ text: t.text, open: t.body.open }), a => readSort(a, t.text), SORT_MS);
      if (!v) return;
      t.log('ready');
      json(t.res, 200, { wants: v.wants.map(w => (w.kind === 'target' ? { ...w, say: TARGET_SAY } : w)), say: v.redFlag ? FLAG_SAY[v.redFlag] : null, flag: v.redFlag });
    }),

    // A question, answered from their own day (coach-answer.js). Nothing is kept of it.
    'POST /api/coach/answer': turn('answer')(async t => {
      const { text, body } = t, earlier = readEarlier(body.earlier), facts = factsFor(t.user.id, t.doc, body);
      const v = await ask(t, ANSWER_SYSTEM, wrong => answerPrompt({ text, facts, earlier, wrong }), (a, last) => readAnswer(a, { facts, asked: text, earlier, last }));
      if (!v) return;
      t.log('ready');
      json(t.res, 200, { say: (v.redFlag ? FLAG_SAY[v.redFlag] + ' ' : '') + v.say, flag: v.redFlag });
    }),

    // A change to My diet: what it would be, and nothing saved.
    'POST /api/coach/diet': turn('diet')(async t => {
      const { res, user, g, doc, log } = t, items = dietItems(doc), at = doc.diet ? doc.diet.updatedAt : null;
      const plain = say => { log('ready'); json(res, 200, { say, rows: [], steps: [] }); };
      if (!items.length) return plain(DIET_LINES.empty);
      const v = await ask(t, DIET_SYSTEM, dietPrompt({ text: t.text, items, proposed: readProposed(t.body.proposed, items) }), a => readDiet(a, items));
      if (!v) return;
      const lead = v.redFlag ? FLAG_SAY[v.redFlag] + ' ' : '';
      if (!v.fit && !v.changes.length) return plain(lead + DIET_LINES.unclear);
      // Read again: a flag just now pauses cuts at once.
      const about = dietFor(user.id, loadDiary(user.id)), find = ref => lookup(user.id, ref);
      let steps, lost = [], near = [];
      if (v.fit) {
        const a = about.advice;
        if (a.state === 'fits') return plain(lead + DIET_LINES.fits);
        if (a.state === 'no-cut' || a.state === 'silent') return plain(lead + DIET_LINES.held);
        if (a.state === 'no-target') return plain(lead + DIET_LINES.none);
        if (!a.changes || !a.changes.length) return plain(lead + DIET_LINES.stuck);
        steps = a.changes.map(c => ({ op: 'qty', id: c.id, qty: c.to }));
      } else {
        const foods = v.changes.map(c => c.food).filter(Boolean);
        const got = foods.length ? await matchFoods(g, user.id, foods, listsFor(user.id), t.until) : [];
        ({ steps, lost, near } = stepsFor(v.changes, items, new Map(foods.map((f, i) => [f, got[i]])), find));
      }
      if (!steps.length) return plain(lead + dietSay({ rows: [], lost, near }));
      const trial = { diet: doc.diet }, r = applySteps(trial, steps, find);
      if (r.error) return plain(lead + DIET_LINES.unclear);
      const sum = d => dietItems(d).reduce((s, i) => ({ kcal: s.kcal + (i.kcal || 0), p: s.p + (i.p || 0) }), { kcal: 0, p: 0 });
      const before = sum(doc), after = sum(trial), no = guard(before.kcal, after.kcal, about);
      if (no) return plain(lead + (no === 'floor' ? DIET_LINES.floor(about.floor) : DIET_LINES.held));
      // Allergies are marked on the new food, as on every food screen.
      const card = cardFor(user.id), refOf = steps.map(s => (s.ref ? card(find(s.ref)) : null));
      log('ready');
      json(res, 200, {
        say: lead + dietSay({ rows: r.rows, lost, near, fit: v.fit }), flag: v.redFlag, steps, at,
        rows: r.rows.map((x, i) => ({ ...x, ...(refOf[i] && refOf[i].may ? { may: refOf[i].may } : {}) })),
        // What the next message is about, if it changes this one. Names and amounts only.
        proposed: v.fit ? steps.map(s => ({ do: 'amount', id: s.id, qty: s.qty, unit: items.find(i => i.id === s.id).unit })) : v.changes.map(c => (c.food ? { ...c, food: { name: c.food.name, qty: c.food.qty, unit: c.food.unit, grams: c.food.grams } } : c)),
        // No numbers for someone who gets none for a reason of health.
        ...(about.limit === 'none' ? { quiet: true } : { before: { kcal: Math.round(before.kcal), p: Math.round(before.p) }, after: { kcal: Math.round(after.kcal), p: Math.round(after.p) }, target: about.target }),
      });
    }),

    'POST /api/coach/diet/apply': async (req, res) => {
      const user = readSession(req);
      if (!user) return json(res, 401, { error: 'not signed in' });
      const body = await readBody(req) || {}, doc = loadDiary(user.id), find = ref => lookup(user.id, ref);
      if (!doc.diet || doc.diet.updatedAt !== body.at) return json(res, 409, { error: 'your diet changed in the meantime. Ask again', code: 'changed' });
      const about = dietFor(user.id, doc), sum = () => dietItems(doc).reduce((s, i) => s + (i.kcal || 0), 0), before = sum(), was = structuredClone(doc.diet);
      const r = applySteps(doc, body.steps, find);
      if (r.error) return json(res, 400, r);
      // Checked again: what the phone sends is not taken on trust.
      const no = guard(before, sum(), about);
      if (no) return json(res, 409, { error: no === 'floor' ? DIET_LINES.floor(about.floor) : DIET_LINES.held, code: no });
      doc.dietBefore = { diet: was, at: doc.diet ? doc.diet.updatedAt : null };
      saveDiary(user.id, doc);
      json(res, 200, { ok: true, quiet: about.limit === 'none', total: Math.round(sum()) });
    },

    // Back to how it was before the last change made here, as long as nothing was changed since.
    'POST /api/coach/diet/undo': async (req, res) => {
      const user = readSession(req);
      if (!user) return json(res, 401, { error: 'not signed in' });
      await readBody(req);
      const doc = loadDiary(user.id), b = doc.dietBefore;
      if (!b || (doc.diet ? doc.diet.updatedAt : null) !== b.at) return json(res, 409, { error: 'your diet was changed after that. Change it back in My diet', code: 'changed' });
      doc.diet = { ...b.diet, updatedAt: new Date().toISOString() }; delete doc.dietBefore;
      saveDiary(user.id, doc);
      json(res, 200, { ok: true });
    },

    // One yes for everything this chat does with an AI. Taken back in Settings with the others
    // (POST /api/coach/checkin/consent, allow false).
    'POST /api/coach/talk/consent': async (req, res) => {
      const user = readSession(req);
      if (!user) return json(res, 401, { error: 'not signed in' });
      const body = await readBody(req) || {};
      if (body.allow !== true) return json(res, 400, { error: 'allow must be true', code: 'input' });
      const g = gate(user.id, {}, { consent: false });
      if (g.error) return refuse(res, g);
      if (body.name !== g.who.name) return json(res, 409, { error: 'the AI company changed: read it again', code: 'consent', ask: { name: g.who.name, noTraining: g.who.noTraining, sends: TALK_SENDS } });
      const on = serverToday(), yes = key => ({ key, name: g.who.name, on });
      // Its list names all that a meal sends, so the meal is not asked about again.
      write(user.id, co => { co.talkConsent = yes(g.who.key); co.mealConsent = yes(g.who.key.replace(TALK_VERSION, MEAL_VERSION)); });
      json(res, 200, { ok: true, allowed: true });
    },
  };
}
