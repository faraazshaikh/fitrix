// The routes behind "What did you eat?" (coach-meal.js holds the rules), wired like the check-in's.
// The order of trust is the same: their words are screened for a crisis before any model sees them, the
// model's answer is only names, amounts and choices, and nothing is written into the diary here. Adding
// the rows is POST /api/diary/meal, after a tap. A photo is passed on and never kept.
import * as cfgStore from './coach/config.js';
import { gate as coachGate, askModel } from './coach-gate.js';
import { coachOf, keepSafe } from './coach-checkin-routes.js';
import { crisisScreen, CRISIS_MESSAGE } from './crisis-core.js';
import { FLAG_SAY } from './coach-checkin.js';
import {
  SLOTS, MEAL_SENDS, MEAL_VERSION, NAME_SYSTEM, PICK_SYSTEM, namePrompt, pickPrompt, readDraft, readNames, readPhoto, readPicks,
  choicesFor, keepRow, rowOf, sayFor, settle,
} from './coach-meal.js';

export const DAILY_MEALS = 60;
const MAX_TEXT = 1000;
const ALL_MS = 100000;     // both questions together: the proxy in front gives up at 120 seconds
const PICK_MS = 40000;
const SECOND_MS = 30000;

export function mealRoutes({ json, readBody, readSession, loadDiary, saveDiary, listsFor, lookup, cardFor, serverToday = () => new Date().toISOString().slice(0, 10) }) {
  const busy = new Set();
  const write = (uid, change) => { const doc = loadDiary(uid); change(coachOf(doc)); saveDiary(uid, doc); };
  const gate = (uid, co, { consent = true } = {}) => coachGate(uid, { yes: consent ? co.mealConsent || null : false, version: MEAL_VERSION, sends: MEAL_SENDS, what: 'this' });
  const refuse = (res, g) => json(res, g.status, { error: g.error, code: g.code, ...(g.ask ? { ask: g.ask } : {}) });
  // The helplines go out whatever else is wrong; the record of it is best effort. Their words are not kept.
  function crisis(res, uid) {
    try { write(uid, co => keepSafe(co, 'crisis', serverToday())); } catch (e) { console.error('coach meal: a crisis answer could not be recorded for', uid, e.message); }
    return json(res, 200, { say: CRISIS_MESSAGE, crisis: true, items: [] });
  }

  return {
    'POST /api/coach/meal': async (req, res) => {
      const user = readSession(req);
      if (!user) return json(res, 401, { error: 'not signed in' });
      const body = await readBody(req) || {};
      const text = typeof body.text === 'string' ? body.text.trim() : '';
      if (crisisScreen(text)) return crisis(res, user.id);
      if (text.length > MAX_TEXT) return json(res, 400, { error: `keep it under ${MAX_TEXT} characters`, code: 'text' });
      const photo = body.photo ? readPhoto(body.photo) : null;
      if (body.photo && !photo) return json(res, 400, { error: 'that photo could not be used: try another one', code: 'photo' });
      if (!text && !photo) return json(res, 400, { error: 'say what you ate first', code: 'text' });
      if (busy.has(user.id)) return json(res, 409, { error: 'Coach is still answering', code: 'busy' });
      busy.add(user.id);
      const startedAt = Date.now(), until = startedAt + ALL_MS;
      const log = (outcome, detail = null) => cfgStore.logJob({ at: new Date().toISOString(), uid: user.id, kind: 'meal', trigger: 'manual', outcome, errorClass: outcome === 'ready' ? null : 'provider', ms: Date.now() - startedAt, detail });
      try {
        const doc = loadDiary(user.id), co = coachOf(doc);
        const g = gate(user.id, co);
        if (g.error) return refuse(res, g);
        const day = serverToday(), n = co.mealsDay && co.mealsDay.d === day ? co.mealsDay.n : 0;
        if (n >= DAILY_MEALS) return json(res, 429, { error: 'that is enough Coach for today: add food by searching instead', code: 'cap' });
        write(user.id, c => { c.mealsDay = { d: day, n: n + 1 }; });

        // 1. What is on the plate.
        const draft = readDraft(body.draft);
        let said = null, failed = null;
        for (let i = 0; i < 2 && !said; i++) {
          const r = await askModel(g, user.id, { system: NAME_SYSTEM, prompt: namePrompt({ text, draft, photo }), images: photo ? [photo] : [], brief: true }, until);
          if (r.error) { failed = r; break; }   // the adapter has tried again already
          const v = readNames(r.text, draft);
          if (v.redFlag === 'crisis') { log('ready'); return crisis(res, user.id); }
          if (v.redFlag) write(user.id, c => keepSafe(c, v.redFlag, day));
          if (v.ok) said = v; else failed = { error: 'unusable answer', detail: 'not the JSON that was asked for', flag: v.redFlag || (failed && failed.flag) };
        }
        if (!said) {
          log('failed', failed.detail || failed.error);
          const flag = failed.flag ? FLAG_SAY[failed.flag] + ' ' : '';
          // A model that only reads text says so in many ways, all with the word image in them.
          if (photo && /\bimages?\b|\bvision\b|multimodal/i.test(failed.detail || '')) return json(res, 502, { error: flag + 'The AI model on this server can’t read photos. Type what you ate instead.', code: 'photo' });
          return json(res, 502, { error: flag + (failed.error === 'timed out' ? 'Coach took too long. Try again, or add it by searching.' : 'Coach could not read that. Try again, or add it by searching.'), code: 'provider' });
        }

        // 2. Which food of the list each new row is. Rows that stay keep theirs.
        const lists = listsFor(user.id), card = cardFor(user.id);
        const kept = new Map();
        for (const f of said.foods) if (f.key) {
          const d = draft.find(x => x.key === f.key), food = d.ref && lookup(user.id, d.ref);
          if (food) kept.set(f, keepRow(d, f, food));
        }
        const rows = said.foods.filter(f => !kept.has(f)).map(food => ({ food, choices: choicesFor(food, lists) }));
        const open = rows.filter(r => r.choices.length);
        let picks = null;
        if (open.length) {
          const r = await askModel(g, user.id, { system: PICK_SYSTEM, prompt: pickPrompt(open), brief: true }, Math.min(until, Date.now() + PICK_MS));
          if (r.text) picks = readPicks(r.text, open);
          // Asked without thinking it is quick (2 seconds, not 35) and gives up too soon on a food that has only
          // a near match. So it thinks about those, and those alone.
          const left = picks ? open.filter((_, i) => !picks[i] || !picks[i].food) : [];
          if (left.length) {
            const again = await askModel(g, user.id, { system: PICK_SYSTEM, prompt: pickPrompt(left) }, Math.min(until, Date.now() + SECOND_MS));
            if (again.text) readPicks(again.text, left).forEach((p, i) => { if (p && p.food) picks[open.indexOf(left[i])] = p; });
          }
        }
        const settled = new Map(settle(open, picks).map((x, i) => [open[i].food, x]));

        // A key of its own for every row: one that stays keeps its key, a new one gets the next number.
        const used = new Set(said.foods.map(f => f.key).filter(Boolean));
        let next = 1;
        const items = said.foods.map(f => {
          let key = f.key;
          if (!key) { while (used.has(String(next))) next++; key = String(next); used.add(key); }
          return rowOf({ key, ...(kept.get(f) || settled.get(f) || { said: f.name, food: null }) }, card);
        });
        log('ready');
        const lead = said.redFlag ? FLAG_SAY[said.redFlag] + ' ' : '';
        json(res, 200, {
          items, meal: said.meal || (SLOTS.includes(body.slot) ? body.slot : null), day: said.day,
          say: lead + sayFor(items, { photo: !!photo, changed: draft.length > 0 }), flag: said.redFlag,
        });
      } catch (e) {
        if (e.code === 'damaged') throw e;   // server.js says what happened to the file
        console.error('coach meal: failed for', user.id, e.message);
        json(res, 500, { error: 'Coach could not answer', code: 'error' });
      } finally {
        busy.delete(user.id);
      }
    },

    // Their yes to what this sends and to whom. Taken back together with the check-in's
    // (POST /api/coach/checkin/consent, allow false).
    'POST /api/coach/meal/consent': async (req, res) => {
      const user = readSession(req);
      if (!user) return json(res, 401, { error: 'not signed in' });
      const body = await readBody(req) || {};
      if (body.allow !== true) return json(res, 400, { error: 'allow must be true', code: 'input' });
      const g = gate(user.id, {}, { consent: false });
      if (g.error) return refuse(res, g);
      if (body.name !== g.who.name) return json(res, 409, { error: 'the AI company changed: read it again', code: 'consent', ask: { name: g.who.name, noTraining: g.who.noTraining, sends: MEAL_SENDS } });
      write(user.id, co => { co.mealConsent = { key: g.who.key, name: g.who.name, on: serverToday() }; });
      json(res, 200, { ok: true, allowed: true });
    },
  };
}
