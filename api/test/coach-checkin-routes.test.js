/* "Talk to Coach" end to end: the real adapter against a local OpenAI-compatible endpoint that
 * answers from a script, so every rule is checked on the path the server really takes. */
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { tempData } from './helpers.mjs';

tempData();
const cfg = await import('../coach/config.js');
const { coachRoutes } = await import('../coach/routes.js');
const { checkinRoutes } = await import('../coach-checkin-routes.js');
const { CRISIS_MESSAGE } = await import('../coach-checkin.js');

const TODAY = '2026-12-20';
const day = n => new Date(Date.parse(TODAY + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);

// A person three weeks in: weighed most days, food logged every day, waist going down.
function person() {
  const bodyweight = [], measurements = [], days = {};
  for (let i = -30; i <= 0; i++) {
    bodyweight.push({ d: day(i), w: 80 + (i % 2) * 0.2 });
    if (i < 0) days[day(i)] = { food: [{ id: 'f' + i, kcal: 2400, p: 150, c: 250, f: 80 }] };
  }
  measurements.push({ d: day(-28), waist: 92 }, { d: day(-14), waist: 91 }, { d: day(-1), waist: 89.5 });
  return { S: { unit: 'kg', sex: 'male', bodyweight, measurements, workouts: [], coach: { consent: { agreedAt: 1 } } }, doc: { v: 1, targets: { kcal: 2400, p: 150, c: 250, f: 80, water: 2500 }, habits: [], days, checkins: {}, recent: [], health: {}, goal: 'recomp' } };
}

let script = [];          // the next answers the endpoint gives, in order
let asked = [];           // what it was sent
async function endpoint() {
  const server = http.createServer((req, res) => {
    let b = ''; req.on('data', d => (b += d)); req.on('end', () => {
      res.setHeader('content-type', 'application/json');
      if (req.url.endsWith('/models')) return res.end(JSON.stringify({ data: [{ id: 'm' }] }));
      asked.push(JSON.parse(b));
      const next = script.shift();
      const content = typeof next === 'string' ? next : JSON.stringify(next);
      res.end(JSON.stringify({ choices: [{ message: { content }, finish_reason: 'stop' }] }));
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { base: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}

function harness(p = person()) {
  const docs = { u1: structuredClone(p.doc) };
  const S = structuredClone(p.S);
  const routes = checkinRoutes({
    json: (res, status, body) => { res.status = status; res.body = body; },
    readBody: async req => req.body || {},
    readSession: req => (req.anon ? null : { id: 'u1', name: 'Faraaz' }),
    loadDiary: uid => structuredClone(docs[uid] || { v: 1, days: {}, health: {} }),
    saveDiary: (uid, doc) => { docs[uid] = structuredClone(doc); },
    readState: () => S,
    diaryTargets: (uid, doc) => (doc.targets ? { targets: doc.targets, targetsFrom: 'own' } : { targets: { water: 2500 }, targetsFrom: null }),
    serverToday: () => TODAY,
  });
  const call = async (key, body, extra = {}) => { const res = {}; await routes[key]({ body: { today: TODAY, ...body }, ...extra }, res); return res; };
  return { call, docs, S };
}

const say = (text, extra = {}) => ({ say: text, filled: {}, numbers: [], redFlag: null, done: false, verdict: null, ...extra });
const ALL = { week: 'good', rating: '7', training: 'fine', sleep: 'ok', hunger: 'ok', stress: 'low', digestion: 'fine', nextGoal: 'walk more' };

let mock;
test.before(async () => {
  mock = await endpoint();
  cfg.reset();
  cfg.save({ enabled: true, provider: 'fixture', auth: {}, models: {}, providerOptions: {}, boundUid: {} });
  const admin = coachRoutes({ json: (res, s, b) => { res.status = s; res.body = b; }, readBody: async r => r.body || {}, readSession: () => ({ id: 'admin', admin: true }), requireAdmin: () => true });
  const res = {}; await admin['POST /api/admin/coach/config']({ body: { provider: 'compatible', baseUrl: mock.base, model: 'm' } }, res);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const r2 = {}; await admin['POST /api/admin/coach/connect']({ body: { type: 'apikey', token: 'k', account: 'lan' } }, r2);
  assert.equal(r2.status, 200, JSON.stringify(r2.body));
});
test.after(() => mock.close());
test.beforeEach(() => { script = []; asked = []; });

test('signed out, no consent, or Coach off: refused before anything is asked', async () => {
  const h = harness();
  assert.equal((await h.call('POST /api/coach/checkin/start', {}, { anon: true })).status, 401);
  h.S.coach = {};
  const r = await h.call('POST /api/coach/checkin/start', {});
  assert.equal(r.status, 403); assert.equal(r.body.code, 'consent');
  assert.equal(asked.length, 0);
});

test('a whole check-in: opener from code, weight and waist from the log, verdict only at the end, then Apply', async () => {
  const h = harness();
  const s = await h.call('POST /api/coach/checkin/start', {});
  assert.equal(s.status, 200, JSON.stringify(s.body));
  const id = s.body.convo.id;
  assert.match(s.body.convo.turns[0].text, /^Hi Faraaz\./);
  assert.equal(s.body.convo.topics.weight, 'filled', "today's weigh-in answers the weight");
  assert.equal(s.body.convo.topics.waist, 'filled', "yesterday's waist answers the waist");

  // An early verdict is refused, and the retry is told why.
  script = [say('All done!', { filled: { week: 'good' }, done: true, verdict: { wins: [], changes: [], focus: 'x', question: '', move: 0 } }), say('Good to hear. How would you rate it?', { filled: { week: 'good' } })];
  let t = await h.call('POST /api/coach/checkin/turn', { id, text: 'good week overall' });
  assert.equal(t.status, 200, JSON.stringify(t.body));
  assert.equal(t.body.done, false);
  assert.match(asked[1].messages.at(-1).content, /REFUSED: verdict given while OPEN_TOPICS is not empty/);
  assert.match(asked[0].messages.at(-1).content, /<their_message>good week overall<\/their_message>/);

  const moves = s.body.moves.map(m => m.kcal);
  const pick = moves.find(m => m !== 0) ?? 0;
  script = [say('Thanks. Here is the plan.', { filled: { rating: '7', training: 'fine', sleep: 'ok', hunger: 'ok', stress: 'low', digestion: 'fine', nextGoal: 'walk more' }, done: true, verdict: { wins: ['Waist is down.'], changes: [], focus: 'Keep walking.', question: '', move: pick } })];
  t = await h.call('POST /api/coach/checkin/turn', { id, text: '7, rest was fine' });
  assert.equal(t.body.done, true, JSON.stringify(t.body));
  if (pick) {
    const a = await h.call('POST /api/coach/checkin/apply', { id, kind: 'kcal' });
    assert.equal(a.status, 200, JSON.stringify(a.body));
    assert.equal(h.docs.u1.targets.kcal, 2400 + pick);
    assert.equal(h.docs.u1.coach.lastMoveOn, TODAY);
    assert.equal((await h.call('POST /api/coach/checkin/apply', { id, kind: 'kcal' })).status, 409, 'once only');
  } else {
    assert.equal((await h.call('POST /api/coach/checkin/apply', { id, kind: 'kcal' })).status, 409, 'no change to apply');
  }
});

test('a crisis in their words: helplines, no model call, the words not kept', async () => {
  const h = harness();
  const { body } = await h.call('POST /api/coach/checkin/start', {});
  const r = await h.call('POST /api/coach/checkin/turn', { id: body.convo.id, text: 'honestly I want to die' });
  assert.equal(r.body.say, CRISIS_MESSAGE);
  assert.equal(asked.length, 0);
  const c = h.docs.u1.coach.convos[0];
  assert.equal(c.status, 'crisis');
  assert.ok(!JSON.stringify(c).includes('want to die'));
  assert.equal((await h.call('POST /api/coach/checkin/turn', { id: c.id, text: 'hello' })).status, 409);
});

test('an invented number twice: the model is dropped for a plain question from code', async () => {
  const h = harness();
  const { body } = await h.call('POST /api/coach/checkin/start', {});
  script = [say('Eat 1,500 kcal.'), say('Try 1,400 kcal.')];
  const r = await h.call('POST /api/coach/checkin/turn', { id: body.convo.id, text: 'ok week' });
  assert.equal(r.body.fallback, true);
  assert.match(r.body.say, /How did the last 7 days go/);
  assert.ok(!JSON.stringify(h.docs.u1).includes('1,500'));
});

test('an eating flag: no cut for four weeks, and Apply refuses a calorie change', async () => {
  const h = harness();
  const { body } = await h.call('POST /api/coach/checkin/start', {});
  const id = body.convo.id;
  script = [say('That sounds hard. Thank you for telling me.', { filled: ALL, redFlag: 'eating', done: true, verdict: { wins: [], changes: [], focus: 'Eat regular meals.', question: '', move: -100 } })];
  const r = await h.call('POST /api/coach/checkin/turn', { id, text: 'I barely ate this week and felt guilty' });
  assert.equal(r.body.done, true, JSON.stringify(r.body));
  assert.equal(r.body.verdict.move, 0);
  assert.equal(h.docs.u1.coach.noCutUntil, day(28));
  assert.equal((await h.call('POST /api/coach/checkin/apply', { id, kind: 'kcal' })).status, 409);
});

test("that's all: the rest is skipped and the verdict comes now", async () => {
  const h = harness();
  const { body } = await h.call('POST /api/coach/checkin/start', {});
  script = [say('Fair enough. Here is the plan.', { done: true, verdict: { wins: [], changes: [], focus: 'Walk.', question: '', move: 0 } })];
  const r = await h.call('POST /api/coach/checkin/turn', { id: body.convo.id, text: "that's all" });
  assert.equal(r.body.done, true, JSON.stringify(r.body));
  assert.equal(r.body.convo.topics.digestion, 'skipped');
  assert.match(asked[0].messages.at(-1).content, /OPEN_TOPICS \[\]/);
});

test('quick form: no model, verdict from code; a trainer plan or old check-in cannot be applied', async () => {
  const h = harness();
  const q = await h.call('POST /api/coach/checkin/quick', { rating: 6, note: 'busy week' });
  assert.equal(q.status, 200);
  assert.equal(q.body.convo.verdict.byCode, true);
  assert.equal(asked.length, 0);
  h.docs.u1.targets = null;
  assert.equal((await h.call('POST /api/coach/checkin/apply', { id: q.body.convo.id, kind: 'protein' })).status, 409);
});

test('memory off: the next check-in is not told about the last one; delete removes it', async () => {
  const h = harness();
  const q = await h.call('POST /api/coach/checkin/quick', { rating: 6 });
  const { body } = await h.call('POST /api/coach/checkin/start', {});
  script = [say('How would you rate the week?', { filled: { week: 'fine' } })];
  await h.call('POST /api/coach/checkin/turn', { id: body.convo.id, text: 'fine' });
  assert.doesNotMatch(asked[0].messages.at(-1).content, /LAST_CHECKIN null/);
  await h.call('POST /api/coach/checkin/settings', { memoryOff: true });
  script = [say('And training?', { filled: { rating: '6' } })];
  await h.call('POST /api/coach/checkin/turn', { id: body.convo.id, text: '6' });
  assert.match(asked[1].messages.at(-1).content, /LAST_CHECKIN null/);
  assert.equal((await h.call('POST /api/coach/checkin/delete', { id: q.body.convo.id })).status, 200);
  assert.equal((await h.call('GET /api/coach/checkins', {})).body.items.length, 1);
});
