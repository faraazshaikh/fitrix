// The routes behind "Talk to Coach" (api/coach-checkin.js holds the rules). server.js hands in its
// helpers, the same way coach/routes.js is wired, so the routes can be tested without a server.
//
// The order of trust: the person's words are screened for a crisis before any model sees them;
// the model's answer is checked by parseReply and refused if it invents a number, a move or an
// ending; a calorie or protein change happens only on Apply, against the brain worked out again
// at that moment. The model call takes seconds, so the diary is read again before anything is
// written: food logged in the meantime is never lost.
import os from 'node:os';
import * as cfgStore from './coach/config.js';
import { adapterFor } from './coach/adapters/index.js';
import { fetchFor } from './coach/node-fetch.js';
import { addDays } from './week-core.js';
import { brainFacts } from './coach-brain.js';
import {
  SYSTEM, CRISIS_MESSAGE, MAX_TURNS, crisisScreen, endRequested, displayFacts, allowedNumbers,
  buildPrompt, parseReply, newConvo, opener, applyReply, fallbackQuestion, codeVerdict, pruneConvos, memoryOf,
} from './coach-checkin.js';

export const DAILY_TURNS = 80;
const TIMEOUT_MS = 60000;
const NO_CUT_DAYS = 28;
const ID = /^[a-z0-9]{8,24}$/;

const coachOf = doc => {
  if (!doc.coach || typeof doc.coach !== 'object') doc.coach = {};
  if (!Array.isArray(doc.coach.convos)) doc.coach.convos = [];
  return doc.coach;
};
const view = c => ({
  id: c.id, startedOn: c.startedOn, status: c.status, quick: !!c.quick, flags: c.flags, verdict: c.verdict, applied: c.applied,
  topics: Object.fromEntries(Object.entries(c.topics || {}).map(([k, t]) => [k, t.state])),
  turns: c.turns.map(t => ({ role: t.role, text: t.text })),
});
const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

export function checkinRoutes({ json, readBody, readSession, loadDiary, saveDiary, readState, diaryTargets, serverToday = () => new Date().toISOString().slice(0, 10) }) {
  const busy = new Set();

  // The phone's own day, if within a day of the server's (the same rule as /api/diary/brain).
  const dayFrom = q => {
    const server = serverToday();
    return /^\d{4}-\d{2}-\d{2}$/.test(q || '') && Math.abs(Date.parse(q + 'T00:00:00Z') - Date.parse(server + 'T00:00:00Z')) <= 86400000 ? q : server;
  };
  const brainFor = (uid, doc, today) => {
    const S = readState(uid) || {};
    const { targets, targetsFrom } = diaryTargets(uid, doc);
    const brain = brainFacts({ S, doc, targets: targets && targets.kcal ? targets : null, targetsFrom: targetsFrom || 'own', goal: doc.goal || null, today });
    return { S, brain, facts: displayFacts(brain, S) };
  };
  // Write one change into the diary as it is now on disk.
  const write = (uid, change) => { const doc = loadDiary(uid); const r = change(doc); if (r && !r.error) saveDiary(uid, doc); return r; };

  // Can this person's check-in reach a model? Only an HTTP provider: one that spawns a runtime
  // needs the job sandbox, which a live conversation does not go through.
  function gate(uid, S) {
    if (!cfgStore.isEnabled()) return { status: 503, error: 'Coach is not switched on on this server', code: 'off' };
    if (!S?.coach?.consent?.agreedAt) return { status: 403, error: 'Coach needs your go-ahead first', code: 'consent' };
    const cfg = cfgStore.load();
    const adapter = adapterFor(cfg.provider);
    if (!adapter) return { status: 503, error: 'no provider configured', code: 'off' };
    if (adapter.spawns !== false) return { status: 503, error: 'the check-in needs a provider reached over the web (OpenRouter, OpenAI, Anthropic, Gemini or a compatible one)', code: 'provider' };
    const cred = cfgStore.credentialFor(uid);
    if (!cred.ok) return { status: 403, error: cred.reason === 'shared-account' ? cred.message : 'this profile has no provider account connected', code: cred.reason === 'shared-account' ? 'shared' : 'off' };
    return { cfg, adapter, cred };
  }

  async function ask(g, uid, prompt) {
    cfgStore.bindInstanceCredential(uid);
    const r = await g.adapter.invoke({
      cfg: g.cfg, prompt, system: SYSTEM, env: cfgStore.jobEnv(os.tmpdir(), g.cred), model: cfgStore.modelFor(g.cfg),
      timeoutMs: TIMEOUT_MS, fetch: fetchFor(TIMEOUT_MS), maxTokens: g.cfg.maxOutputTokens,
    });
    return r && r.code === 0 ? { text: r.text } : { error: r && r.timedOut ? 'timed out' : 'provider error' };
  }

  return {
    // Starts a check-in, or picks up today's open one. The first line is written by code.
    'POST /api/coach/checkin/start': async (req, res) => {
      const user = readSession(req);
      if (!user) return json(res, 401, { error: 'not signed in' });
      const body = await readBody(req);
      const today = dayFrom(body && body.today);
      const doc = loadDiary(user.id);
      const { S, brain, facts } = brainFor(user.id, doc, today);
      const g = gate(user.id, S);
      if (g.error) return json(res, g.status, { error: g.error, code: g.code });
      const open = coachOf(doc).convos.find(c => c.status === 'open' && c.startedOn >= addDays(today, -1));
      if (open) return json(res, 200, { convo: view(open), moves: brain.moves, protein: brain.protein, resumed: true });
      const convo = newConvo({ id: newId(), today, brain });
      convo.turns.push({ role: 'coach', text: opener(facts, user.name), at: today });
      write(user.id, d => { const co = coachOf(d); co.convos = pruneConvos([...co.convos, convo], today); return { ok: true }; });
      json(res, 200, { convo: view(convo), moves: brain.moves, protein: brain.protein });
    },

    'POST /api/coach/checkin/turn': async (req, res) => {
      const user = readSession(req);
      if (!user) return json(res, 401, { error: 'not signed in' });
      const body = await readBody(req);
      const id = String(body && body.id || '');
      const text = typeof (body && body.text) === 'string' ? body.text.trim() : '';
      const max = cfgStore.load().maxMessageLen || 1000;
      if (!ID.test(id)) return json(res, 400, { error: 'id missing', code: 'id' });
      if (!text) return json(res, 400, { error: 'say something first', code: 'text' });
      if (text.length > max) return json(res, 400, { error: `keep it under ${max} characters`, code: 'text' });
      if (busy.has(user.id)) return json(res, 409, { error: 'Coach is still answering', code: 'busy' });
      const today = dayFrom(body.today);
      busy.add(user.id);
      try {
        let doc = loadDiary(user.id);
        let convo = coachOf(doc).convos.find(c => c.id === id);
        if (!convo) return json(res, 404, { error: 'check-in not found', code: 'id' });
        if (convo.status !== 'open') return json(res, 409, { error: 'this check-in is finished', code: 'closed' });

        // A crisis is caught here, from their own words, before any model is asked anything. The
        // words themselves are not kept.
        if (crisisScreen(text)) {
          write(user.id, d => {
            const c = coachOf(d).convos.find(x => x.id === id);
            c.turns.push({ role: 'me', text: '(not kept)', at: today }, { role: 'coach', text: CRISIS_MESSAGE, at: today });
            c.status = 'crisis'; if (!c.flags.includes('crisis')) c.flags.push('crisis');
            return { ok: true };
          });
          return json(res, 200, { say: CRISIS_MESSAGE, crisis: true, done: true });
        }

        const { S, brain, facts } = brainFor(user.id, doc, today);
        const g = gate(user.id, S);
        if (g.error) return json(res, g.status, { error: g.error, code: g.code });
        const co = coachOf(doc);
        const day = co.turnsDay && co.turnsDay.d === today ? co.turnsDay.n : 0;
        if (day >= DAILY_TURNS) return json(res, 429, { error: 'that is enough Coach for today: try again tomorrow, or use the quick form', code: 'cap' });

        // Their message is saved before the model is asked, so it is not lost if the call fails.
        const mine = convo.turns.filter(t => t.role === 'me').length + 1;
        const ended = endRequested(text) || mine >= MAX_TURNS;
        write(user.id, d => {
          const c = coachOf(d);
          c.turnsDay = { d: today, n: day + 1 };
          const x = c.convos.find(y => y.id === id);
          x.turns.push({ role: 'me', text, at: today });
          // "That's all" (or the turn limit): the rest is skipped, so the model's next job is the verdict.
          if (ended) for (const k of Object.keys(x.topics)) if (x.topics[k].state === 'open') x.topics[k] = { state: 'skipped' };
          return { ok: true };
        });
        doc = loadDiary(user.id);
        convo = coachOf(doc).convos.find(c => c.id === id);
        const memOff = !!coachOf(doc).memoryOff;
        const last = memOff ? null : memoryOf([...coachOf(doc).convos].reverse().find(c => c.id !== id && c.status === 'done'));
        const ctx = { convo, allowed: allowedNumbers(facts, convo), moves: brain.moves.map(m => m.kcal) };

        // Two tries; the second is told exactly what was refused.
        let reply = null, errors = [];
        for (let i = 0; i < 2 && !reply; i++) {
          const prompt = buildPrompt(convo, facts, last) + (errors.length ? '\n\nYOUR LAST ANSWER WAS REFUSED: ' + errors.join('; ') + '. Answer again.' : '');
          const r = await ask(g, user.id, prompt);
          if (r.error) { errors = [r.error]; continue; }
          const p = parseReply(r.text, ctx);
          if (p.ok) reply = p.reply; else errors = p.errors;
        }

        let out;
        write(user.id, d => {
          const c = coachOf(d);
          const x = c.convos.find(y => y.id === id);
          if (!reply) {
            // The model could not be used: a plain question from code, or the code-written verdict.
            x.aiFailures = (x.aiFailures || 0) + 1;
            const q = fallbackQuestion(x);
            if (q) { x.turns.push({ role: 'coach', text: q.say, at: today }); out = { say: q.say, fallback: true, done: false }; }
            else { x.verdict = codeVerdict(brain); x.status = 'done'; x.turns.push({ role: 'coach', text: 'Here is your plan for the week.', at: today }); out = { say: 'Here is your plan for the week.', fallback: true, done: true, verdict: x.verdict }; }
            return { ok: true };
          }
          if (reply.redFlag === 'crisis') {
            x.turns.push({ role: 'coach', text: CRISIS_MESSAGE, at: today });
            x.status = 'crisis'; if (!x.flags.includes('crisis')) x.flags.push('crisis');
            out = { say: CRISIS_MESSAGE, crisis: true, done: true };
            return { ok: true };
          }
          // Food worries: no calorie cut for four weeks, whatever is said later.
          if (reply.redFlag === 'eating') c.noCutUntil = addDays(today, NO_CUT_DAYS);
          out = { ...applyReply(x, reply, { today }), flag: reply.redFlag };
          return { ok: true };
        });
        const fresh = coachOf(loadDiary(user.id)).convos.find(c => c.id === id);
        json(res, 200, { ...out, convo: view(fresh), moves: brain.moves, protein: brain.protein });
      } catch (e) {
        console.error('coach check-in: turn failed for', user.id, e.message);
        json(res, 500, { error: 'Coach could not answer', code: 'error' });
      } finally {
        busy.delete(user.id);
      }
    },

    // Applies the verdict's calorie change, or the protein target, after a tap. Worked out again
    // now: if the week's facts no longer allow it, it is refused.
    'POST /api/coach/checkin/apply': async (req, res) => {
      const user = readSession(req);
      if (!user) return json(res, 401, { error: 'not signed in' });
      const body = await readBody(req);
      const id = String(body && body.id || ''), kind = body && body.kind;
      if (!ID.test(id) || !['kcal', 'protein'].includes(kind)) return json(res, 400, { error: 'id and kind (kcal or protein) needed', code: 'input' });
      const today = dayFrom(body.today);
      const doc = loadDiary(user.id);
      const { brain } = brainFor(user.id, doc, today);
      const r = write(user.id, d => {
        const x = coachOf(d).convos.find(c => c.id === id);
        if (!x) return { error: 'check-in not found', code: 'id' };
        if (x.status !== 'done' || !x.verdict) return { error: 'finish the check-in first', code: 'open' };
        if (x.startedOn < addDays(today, -7)) return { error: 'this check-in is more than a week old', code: 'old' };
        if (x.applied.some(a => a.kind === kind)) return { error: 'already applied', code: 'done' };
        if (brain.targetsFrom === 'plan' || !d.targets) return { error: 'your targets come from your trainer: ask them', code: 'plan' };
        const t = { ...d.targets };
        let from, to;
        if (kind === 'kcal') {
          const move = Number(x.verdict.move);
          if (x.flags.includes('medical') || x.flags.includes('eating')) return { error: 'no calorie change after what you shared: talk to a doctor first', code: 'flag' };
          const m = brain.moves.find(mv => mv.kcal === move);
          if (!move || !m) return { error: 'that change is not allowed this week', code: 'move' };
          from = t.kcal; to = m.to;
          // Carbs take up the change (4 kcal a gram), so the macros still add up.
          if (t.c != null) t.c = Math.max(0, Math.round(t.c + move / 4));
          t.kcal = to;
          coachOf(d).lastMoveOn = today;
        } else {
          const p = brain.protein && brain.protein.move;
          if (!p) return { error: 'your protein target is already in range', code: 'move' };
          from = t.p ?? null; to = p;
          // Calories stay the same: the extra protein comes out of carbs.
          if (t.c != null && from != null) t.c = Math.max(0, t.c - (p - from));
          t.p = p;
        }
        const ok = t.kcal >= 800 && t.kcal <= 6000 && (t.p == null || t.p <= 600) && (t.c == null || t.c <= 600);
        if (!ok) return { error: 'that change would put a target out of range', code: 'range' };
        d.targets = t;
        x.applied.push({ kind, from, to, on: today });
        return { ok: true, targets: d.targets, applied: { kind, from, to } };
      });
      if (r.error) return json(res, r.code === 'id' ? 404 : 409, r);
      json(res, 200, r);
    },

    // The 60-second form: no model at all. Also what the screen offers when Coach is off.
    'POST /api/coach/checkin/quick': async (req, res) => {
      const user = readSession(req);
      if (!user) return json(res, 401, { error: 'not signed in' });
      const body = await readBody(req) || {};
      const today = dayFrom(body.today);
      const note = typeof body.note === 'string' ? body.note.trim().slice(0, 600) : '';
      const rating = Number.isInteger(body.rating) && body.rating >= 1 && body.rating <= 10 ? body.rating : null;
      if (note && crisisScreen(note)) return json(res, 200, { say: CRISIS_MESSAGE, crisis: true, done: true });
      const doc = loadDiary(user.id);
      const { brain } = brainFor(user.id, doc, today);
      const convo = newConvo({ id: newId(), today, brain });
      for (const k of Object.keys(convo.topics)) convo.topics[k] = { state: 'skipped' };
      if (rating) convo.topics.rating = { state: 'filled', value: String(rating) };
      if (note) { convo.topics.week = { state: 'filled', value: note }; convo.turns.push({ role: 'me', text: note, at: today }); }
      convo.quick = true; convo.status = 'done'; convo.verdict = codeVerdict(brain);
      write(user.id, d => { const co = coachOf(d); co.convos = pruneConvos([...co.convos, convo], today); return { ok: true }; });
      json(res, 200, { convo: view(convo), moves: brain.moves, protein: brain.protein, reasons: brain.reasons });
    },

    // Their check-ins, newest first, and whether Coach remembers the last one.
    'GET /api/coach/checkins': async (req, res) => {
      const user = readSession(req);
      if (!user) return json(res, 401, { error: 'not signed in' });
      const co = coachOf(loadDiary(user.id));
      json(res, 200, { items: [...co.convos].reverse().map(view), memoryOff: !!co.memoryOff, noCutUntil: co.noCutUntil || null });
    },

    'POST /api/coach/checkin/delete': async (req, res) => {
      const user = readSession(req);
      if (!user) return json(res, 401, { error: 'not signed in' });
      const body = await readBody(req);
      const id = String(body && body.id || '');
      const r = write(user.id, d => {
        const co = coachOf(d);
        const n = co.convos.length;
        co.convos = co.convos.filter(c => c.id !== id);
        return co.convos.length < n ? { ok: true } : { error: 'check-in not found', code: 'id' };
      });
      json(res, r.error ? 404 : 200, r);
    },

    // memoryOff: the next check-in is not told about the last one. noCut false: cuts allowed again.
    'POST /api/coach/checkin/settings': async (req, res) => {
      const user = readSession(req);
      if (!user) return json(res, 401, { error: 'not signed in' });
      const body = await readBody(req) || {};
      const r = write(user.id, d => {
        const co = coachOf(d);
        if (typeof body.memoryOff === 'boolean') co.memoryOff = body.memoryOff;
        if (body.noCut === false) delete co.noCutUntil;
        return { ok: true, memoryOff: !!co.memoryOff, noCutUntil: co.noCutUntil || null };
      });
      json(res, 200, r);
    },
  };
}
