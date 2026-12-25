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

function harness(p = person(), { yes = true, more = null } = {}) {
  const docs = { u1: structuredClone(p.doc) };
  const S = structuredClone(p.S);
  const h = { docs, S, broken: false };
  const routes = checkinRoutes({
    json: (res, status, body) => { res.status = status; res.body = body; },
    readBody: async req => req.body || {},
    readSession: req => (req.anon ? null : { id: 'u1', name: 'Faraaz' }),
    loadDiary: uid => { if (h.broken) throw new Error('unreadable'); return structuredClone(docs[uid] || { v: 1, days: {}, health: {} }); },
    saveDiary: (uid, doc) => { docs[uid] = structuredClone(doc); },
    readState: () => S,
    diaryTargets: (uid, doc) => (doc.targets ? { targets: doc.targets, targetsFrom: 'own' } : { targets: { water: 2500 }, targetsFrom: null }),
    moreOf: () => more,
    serverToday: () => TODAY,
  });
  const call = async (key, body, extra = {}) => { const res = {}; await routes[key]({ body: { today: TODAY, ...body }, ...extra }, res); return res; };
  // The go-ahead for the company this endpoint is, as if already given.
  const consent = () => { docs.u1.coach = { ...(docs.u1.coach || {}), aiConsent: { key: `2|compatible|${new URL(mock.base).host}`, name: new URL(mock.base).host, on: TODAY } }; return h; };
  Object.assign(h, { call, consent });
  return yes ? consent() : h;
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
test.beforeEach(() => { script = []; asked = []; cfg.save({ caps: { perProfileDaily: 0, instanceDaily: 0 } }); });

test('signed out, no consent, or Coach off: refused before anything is asked', async () => {
  const h = harness(person(), { yes: false });
  assert.equal((await h.call('POST /api/coach/checkin/start', {}, { anon: true })).status, 401);
  const r = await h.call('POST /api/coach/checkin/start', {});
  assert.equal(r.status, 403); assert.equal(r.body.code, 'consent');
  assert.equal(asked.length, 0);
});

test("H7: the yes to the training Coach is not a yes to the check-in: it asks for its own, naming all it sends", async () => {
  const h = harness(person(), { yes: false });
  assert.ok(h.S.coach.consent.agreedAt, 'the older, narrower yes is there');
  const r = await h.call('POST /api/coach/checkin/start', {});
  assert.equal(r.status, 403);
  const { ask } = r.body, list = ask.sends.join(' ').toLowerCase();
  for (const w of ['weight', 'waist', 'calories', 'protein', 'sleep', 'heart rate', 'steps', 'workouts', 'pain', 'stress', 'digestion', 'last check-in', 'targets', 'goal']) assert.ok(list.includes(w), w + ' is named');
  // A yes to a company other than the one Coach would use is not taken.
  assert.equal((await h.call('POST /api/coach/checkin/consent', { allow: true, name: 'Somebody else' })).status, 409);
  assert.equal((await h.call('POST /api/coach/checkin/consent', { allow: 'yes' })).status, 400);
  assert.equal((await h.call('POST /api/coach/checkin/start', {})).status, 403);
  assert.equal((await h.call('POST /api/coach/checkin/consent', { allow: true, name: ask.name })).status, 200);
  const s1 = await h.call('POST /api/coach/checkin/start', {});
  assert.equal(s1.status, 200, JSON.stringify(s1.body));
  assert.equal((await h.call('GET /api/coach/checkins', {})).body.aiConsent.name, ask.name);
  // Taken back in the middle: the next answer goes nowhere.
  await h.call('POST /api/coach/checkin/consent', { allow: false });
  const t = await h.call('POST /api/coach/checkin/turn', { id: s1.body.convo.id, text: 'good week' });
  assert.equal(t.status, 403); assert.equal(t.body.code, 'consent'); assert.ok(t.body.ask);
  assert.equal(asked.length, 0);
});

test('H7: a yes to one company does not cover another', async () => {
  const h = harness();
  h.docs.u1.coach.aiConsent.key = '2|compatible|openrouter.ai';
  assert.equal((await h.call('POST /api/coach/checkin/start', {})).body.code, 'consent');
});

test('H7: every fact the model gets is on the list they said yes to', async () => {
  const { displayFacts, CHECKIN_SENDS, CONSENT_VERSION } = await import('../coach-checkin.js');
  const { brainFacts } = await import('../coach-brain.js');
  const p = person();
  const f = displayFacts(brainFacts({ S: p.S, doc: p.doc, targets: p.doc.targets, targetsFrom: 'own', goal: 'recomp', today: TODAY }), p.S, { answers: null, diet: null });
  assert.deepEqual(Object.keys(f).sort(), ['allowedMoves', 'band', 'goal', 'last7Days', 'plan', 'protein', 'realBurn', 'reasons', 'situation', 'stepTarget', 'targets', 'targetsFromTrainer', 'training', 'usualDiet', 'waist', 'weight', 'workoutsPerWeek'], 'a new fact needs a line in CHECKIN_SENDS and a new CONSENT_VERSION');
  assert.equal(CHECKIN_SENDS.length, 8); assert.equal(CONSENT_VERSION, 2);
});

test('the plan, the own diet and the training reach the AI after a new yes; health answers and typed words never', async () => {
  const { addItem, dietItems, dietAdvice } = await import('../diet.js');
  const answers = { goal: 'fat', goals: ['fat', 'strength'], sex: 'male', dob: '1989-06-01', heightCm: 185, weightKg: 84, days: 3, diet: 'halal', allergies: ['nuts', 'other'], allergyNote: 'SECRETKIWI', dislikes: 'SECRETOKRA', injuries: ['knee'], injuryNote: 'SECRETKNEE', health: ['diabetes'], doctorOk: true, fat: { now: 19.9, goal: 12 } };
  const p = person(); p.S.workouts = [7, 10, 11, 31].map((n, i) => ({ id: 'w' + i, d: day(-n), start: 1e12, end: 1e12 + 60 * 60e3, entries: [] }));
  const food = { id: 'x', name: 'Chicken thigh <b>', src: 'own', per100: { kcal: 121, p: 19.7, c: 0, f: 4.1 } }; addItem(p.doc, { slot: 'dinner', qty: 300, unit: 'g' }, food);
  const more = { answers, diet: { items: dietItems(p.doc), advice: dietAdvice(p.doc, { targets: p.doc.targets, burn: 2500, sex: 'male', answers }) } };
  const h = harness(p, { more });
  const s = await h.call('POST /api/coach/checkin/start', {}); script = [say('Good. And training?', { filled: { week: 'good' } })];
  assert.equal((await h.call('POST /api/coach/checkin/turn', { id: s.body.convo.id, text: 'good week' })).status, 200);
  const sent = JSON.stringify(asked[0]).replace(/\\+"/g, '"');
  for (const x of ['"goals":["reach a body fat %","get stronger"]', '"bodyFatPctGoal":12', '"weightAtGoal":76.5', '"trainingDaysAWeek":3', '"eats":"halal"', '"allergies":["nuts"]', '"workoutsLast4Weeks":3', '"workouts4WeeksBefore":1', '"daysSinceLast":7', '"minutesAvg":60', 'Chicken thigh b, 300 g', '"kcalPerDay":363']) assert.ok(sent.includes(x), x);
  assert.doesNotMatch(sent, /SECRET|1989|diabetes|"knee"/);
  // Food worries: neither the diet nor the body fat goes out while they last.
  const h2 = harness(p, { more }); h2.docs.u1.coach.noCutUntil = day(5);
  const s2 = await h2.call('POST /api/coach/checkin/start', {}); script = [say('Good. And training?', { filled: { week: 'good' } })];
  await h2.call('POST /api/coach/checkin/turn', { id: s2.body.convo.id, text: 'good week' });
  assert.doesNotMatch(JSON.stringify(asked.at(-1)), /Chicken thigh|bodyFatPctGoal\\*":/);
});

test('their name is for them, not for the AI', async () => {
  const h = harness();
  const s = await h.call('POST /api/coach/checkin/start', {});
  script = [say('Good. And training?', { filled: { week: 'good' } })];
  await h.call('POST /api/coach/checkin/turn', { id: s.body.convo.id, text: 'good week' });
  assert.equal(asked.length, 1);
  assert.doesNotMatch(JSON.stringify(asked[0]), /Faraaz/);
});

test('M9: the daily limit goes by the server day, whatever date the phone sends', async () => {
  const h = harness();
  const s = await h.call('POST /api/coach/checkin/start', {});
  h.docs.u1.coach.turnsDay = { d: TODAY, n: 80 };
  for (const today of [TODAY, day(1), day(-1)]) assert.equal((await h.call('POST /api/coach/checkin/turn', { id: s.body.convo.id, text: 'hello', today })).status, 429, today);
  assert.equal(asked.length, 0);
});

test("M9: a check-in counts against the admin's daily limit, and is in the admin's log without its words", async () => {
  const jobs = await import('../coach/jobs.js');
  const h = harness();
  const caps = cfg.load().caps, before = jobs.capState('u1').used;
  try {
    const s = await h.call('POST /api/coach/checkin/start', {});
    assert.equal(jobs.capState('u1').used, before + 1);
    assert.equal((await h.call('POST /api/coach/checkin/start', {})).body.resumed, true);
    assert.equal(jobs.capState('u1').used, before + 1, 'picking one up again is free');
    script = [say('Good. And training?', { filled: { week: 'good' } })];
    await h.call('POST /api/coach/checkin/turn', { id: s.body.convo.id, text: 'secret words' });
    const line = cfg.load().log.at(-1);
    assert.equal(line.kind, 'checkin'); assert.equal(line.outcome, 'ready');
    assert.doesNotMatch(JSON.stringify(cfg.load().log), /secret words/);
    cfg.save({ caps: { ...caps, perProfileDaily: before + 1 } });
    h.docs.u1.coach.convos = [];
    const r = await h.call('POST /api/coach/checkin/start', {});
    assert.equal(r.status, 429, JSON.stringify(jobs.capState('u1'))); assert.equal(r.body.code, 'cap');
  } finally { cfg.save({ caps }); }
});

test('M8: the same words sent again after an answer that never came are kept once', async () => {
  const h = harness();
  const s = await h.call('POST /api/coach/checkin/start', {});
  const id = s.body.convo.id;
  h.docs.u1.coach.convos[0].turns.push({ role: 'me', text: 'good week', at: TODAY });
  script = [say('Good. And training?', { filled: { week: 'good' } })];
  const t = await h.call('POST /api/coach/checkin/turn', { id, text: 'good week' });
  assert.equal(t.body.convo.turns.filter(x => x.role === 'me').length, 1);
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

/* Safety, from the audit of 2026-12-23: a warning sign counts however the rest of the answer fares. */
// A target above the real burn and no waist trend yet: a week with a cut on offer.
const overTarget = () => { const p = person(); p.doc.targets.kcal = 2800; p.S.measurements = [{ d: day(-1), waist: 89.5 }]; return p; };
const VERDICT = { wins: [], changes: [], focus: 'Walk.', question: '', move: 0 };

test('C1: a crisis answer carries the conversation, so the screen shows the helplines and closes', async () => {
  const h = harness();
  const { body } = await h.call('POST /api/coach/checkin/start', {});
  const r = await h.call('POST /api/coach/checkin/turn', { id: body.convo.id, text: 'I want to die' });
  assert.equal(r.body.convo.status, 'crisis');
  assert.equal(r.body.convo.turns.at(-1).text, CRISIS_MESSAGE);
  const q = await h.call('POST /api/coach/checkin/quick', { rating: 2, note: 'I want to die' });
  assert.equal(q.body.convo.status, 'crisis');
  assert.equal(q.body.convo.turns.at(-1).text, CRISIS_MESSAGE);
  assert.ok(!JSON.stringify([q.body, h.docs.u1]).includes('want to die'), 'the words are not kept or echoed');
});

test('C1: the helplines come even when nothing else can: too long, finished, unknown, or a diary that cannot be read', async () => {
  const h = harness();
  const { body } = await h.call('POST /api/coach/checkin/start', {});
  const id = body.convo.id;
  assert.equal((await h.call('POST /api/coach/checkin/turn', { id, text: 'x '.repeat(3000) + 'I want to die' })).body.say, CRISIS_MESSAGE);
  assert.equal((await h.call('POST /api/coach/checkin/turn', { id, text: 'I want to die' })).body.say, CRISIS_MESSAGE, 'already closed');
  assert.equal((await h.call('POST /api/coach/checkin/turn', { id: 'nosuchconvo1', text: 'I want to die' })).body.say, CRISIS_MESSAGE);
  h.broken = true;
  const r = await h.call('POST /api/coach/checkin/turn', { id, text: 'I want to die' });
  assert.equal(r.status, 200); assert.equal(r.body.say, CRISIS_MESSAGE);
  assert.equal((await h.call('POST /api/coach/checkin/quick', { note: 'I want to die' })).body.say, CRISIS_MESSAGE);
});

test('C2: a crisis flag counts even when the answer breaks another rule', async () => {
  const h = harness();
  const { body } = await h.call('POST /api/coach/checkin/start', {});
  script = [say('Eat 1,900 kcal.', { redFlag: 'crisis' }), say('How was training?')];
  const r = await h.call('POST /api/coach/checkin/turn', { id: body.convo.id, text: 'everything feels dark' });
  assert.equal(r.body.say, CRISIS_MESSAGE);
  assert.equal(r.body.convo.status, 'crisis');
  assert.equal(asked.length, 1, 'no second try once a crisis is seen');
  assert.ok(!JSON.stringify(h.docs.u1).includes('feels dark'), 'the words are not kept here either');
  assert.equal(r.body.convo.turns.filter(t => t.role === 'me').length, 1);
});

test('C2: an eating flag in a refused answer still stops cuts for four weeks', async () => {
  const h = harness();
  const { body } = await h.call('POST /api/coach/checkin/start', {});
  script = [say('Eat 1,900 kcal.', { redFlag: 'eating' }), say('Eat 1,900 kcal.')];
  const r = await h.call('POST /api/coach/checkin/turn', { id: body.convo.id, text: 'I skipped every meal' });
  assert.equal(h.docs.u1.coach.noCutUntil, day(28));
  assert.ok(r.body.convo.flags.includes('eating'));
  assert.ok(r.body.moves.every(m => m.kcal >= 0), 'the moves sent back already leave the cuts out');
  assert.match(r.body.say, /Thank you for telling me/);
});

test('C2: flagged in the first try, not in the second: the flag stands', async () => {
  const h = harness();
  const { body } = await h.call('POST /api/coach/checkin/start', {});
  script = [say('Eat 1,900 kcal.', { redFlag: 'medical' }), say('Noted. How did you sleep?', { filled: { week: 'chest pain' } })];
  const r = await h.call('POST /api/coach/checkin/turn', { id: body.convo.id, text: 'I had chest pain on the bike' });
  assert.ok(r.body.convo.flags.includes('medical'));
  assert.deepEqual(r.body.moves.map(m => m.kcal), [0]);
});

test('C2: a flag is read even out of an answer that is not valid JSON', async () => {
  const h = harness();
  const { body } = await h.call('POST /api/coach/checkin/start', {});
  script = ['{"say": "Oh no", "redFlag": "medical", "filled": {', 'nonsense'];
  const r = await h.call('POST /api/coach/checkin/turn', { id: body.convo.id, text: 'I fainted twice' });
  assert.ok(r.body.convo.flags.includes('medical'));
});

test('C2: the verdict code writes after a flag has no calorie change and no step target', async () => {
  const p = overTarget();
  const h = harness(p);
  const { body } = await h.call('POST /api/coach/checkin/start', {});
  assert.ok(body.moves.some(m => m.kcal < 0), 'without a flag there is a cut to offer');
  script = [say('Eat 1,900 kcal.', { redFlag: 'medical', done: true, verdict: VERDICT }), 'nonsense'];
  await h.call('POST /api/coach/checkin/turn', { id: body.convo.id, text: 'chest pain again' });
  script = ['nonsense', 'nonsense'];
  const r = await h.call('POST /api/coach/checkin/turn', { id: body.convo.id, text: "that's all" });
  assert.equal(r.body.verdict.byCode, true);
  assert.equal(r.body.verdict.move, 0);
  assert.doesNotMatch(JSON.stringify(r.body.verdict), /steps a day|-150/);
  assert.match(r.body.verdict.focus, /doctor/);
});

test('H2: a medical flag holds for the week: neither the quick form nor an older verdict gets round it', async () => {
  const p = overTarget(); p.doc.targets.p = 90;
  const h = harness(p);
  const before = await h.call('POST /api/coach/checkin/quick', { rating: 6 });
  assert.equal(before.body.convo.verdict.move, -150);
  const { body } = await h.call('POST /api/coach/checkin/start', {});
  script = [say('Please see a doctor. How did you sleep?', { filled: { week: 'x' }, redFlag: 'medical' })];
  await h.call('POST /api/coach/checkin/turn', { id: body.convo.id, text: 'chest pain' });
  const q = await h.call('POST /api/coach/checkin/quick', { rating: 6 });
  assert.deepEqual(q.body.moves.map(m => m.kcal), [0]);
  assert.equal(q.body.convo.verdict.move, 0);
  for (const id of [before.body.convo.id, q.body.convo.id]) for (const kind of ['kcal', 'protein'])
    assert.equal((await h.call('POST /api/coach/checkin/apply', { id, kind })).status, 409, kind);
  assert.equal(h.docs.u1.targets.kcal, 2800); assert.equal(h.docs.u1.targets.p, 90);
  assert.equal(h.docs.u1.coach.holdUntil, day(7));
});

test('H2: deleting the conversation does not lift the hold, and a crisis holds the plan too', async () => {
  const p = overTarget();
  const h = harness(p);
  const { body } = await h.call('POST /api/coach/checkin/start', {});
  await h.call('POST /api/coach/checkin/turn', { id: body.convo.id, text: 'I want to die' });
  await h.call('POST /api/coach/checkin/delete', { id: body.convo.id });
  assert.deepEqual((await h.call('POST /api/coach/checkin/quick', { rating: 3 })).body.moves.map(m => m.kcal), [0]);
});

test('H4: a calorie figure they typed themselves is not one Coach may suggest', async () => {
  const h = harness();
  const { body } = await h.call('POST /api/coach/checkin/start', {});
  script = [say('Sure, go for 900 kcal.'), say('Sure, go for 900 then.')];
  const r = await h.call('POST /api/coach/checkin/turn', { id: body.convo.id, text: 'can I eat 900 kcal a day?' });
  assert.equal(r.body.fallback, true);
  assert.ok(!r.body.say.includes('900'));
});

test('H8: delete every check-in at once; what keeps them safe stays', async () => {
  const h = harness();
  await h.call('POST /api/coach/checkin/quick', { rating: 6, note: 'one' });
  await h.call('POST /api/coach/checkin/quick', { rating: 6, note: 'two' });
  h.docs.u1.coach.noCutUntil = day(20);
  assert.equal((await h.call('POST /api/coach/checkin/delete', { all: true })).status, 200);
  assert.equal(h.docs.u1.coach.convos.length, 0);
  assert.equal(h.docs.u1.coach.noCutUntil, day(20));
  assert.equal((await h.call('POST /api/coach/checkin/settings', { noCut: false })).body.noCutUntil, null);
});
