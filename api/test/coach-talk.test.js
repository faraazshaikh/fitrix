/* The one Coach chat: sorting a message, and changes to My diet, against a local OpenAI-compatible
 * endpoint that answers from a script. */
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { tempData } from './helpers.mjs';

tempData();
const cfg = await import('../coach/config.js');
const { coachRoutes } = await import('../coach/routes.js');
const { talkRoutes, DAILY_TALKS } = await import('../coach-talk-routes.js');
const { CRISIS_MESSAGE } = await import('../crisis-core.js');
const T = await import('../coach-talk.js');
const { addItem, dietAdvice, dietItems } = await import('../diet.js');

const TODAY = '2026-12-31';
const LIST = [
  { id: 'l:roti', name: 'Chapati/Roti', src: 'indb', per100: { kcal: 200, p: 6, c: 36, f: 3.5 }, serving: { unit: 'chapati', g: 36 } },
  { id: 'l:rice', name: 'Rice, white, raw', src: 'usda', per100: { kcal: 356, p: 7, c: 80, f: 0.6 } },
  { id: 'l:egg', name: 'Egg, boiled', src: 'usda', per100: { kcal: 155, p: 12.6, c: 1.1, f: 10.6 }, serving: { unit: 'egg', g: 50 } },
  { id: 'l:thigh', name: 'Chicken thigh, raw', src: 'usda', per100: { kcal: 121, p: 19.7, c: 0, f: 4.1 } },
  { id: 'l:nuts', name: 'Walnuts', src: 'usda', per100: { kcal: 654, p: 15, c: 14, f: 65 }, serving: { unit: 'half', g: 4 } },
  { id: 'l:curd', name: 'Curd (dahi)', src: 'indb', per100: { kcal: 60, p: 3.5, c: 5, f: 3 } },
];
const byId = ref => LIST.find(f => f.id === ref) || null;
const food = (name, extra = {}) => ({ name, search: [], qty: 1, unit: 'piece', grams: 100, guessed: false, ...extra });
const pick = (...p) => ({ picks: p.map(([row, no, qty, unit, near]) => ({ row, pick: no, qty, unit, near: !!near })) });
const ans = (changes, extra = {}) => ({ changes, fit: false, unclear: false, redFlag: null, ...extra });

let script = [], asked = [], mock;
async function endpoint() {
  const server = http.createServer((req, res) => {
    let b = ''; req.on('data', d => (b += d)); req.on('end', () => {
      res.setHeader('content-type', 'application/json');
      if (req.url.endsWith('/models')) return res.end(JSON.stringify({ data: [{ id: 'm' }] }));
      asked.push(JSON.parse(b)); const next = script.shift();
      res.end(JSON.stringify({ choices: [{ message: { content: typeof next === 'string' ? next : JSON.stringify(next ?? {}) }, finish_reason: 'stop' }] }));
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { base: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}
const DIET = [['breakfast', 'l:egg', 4, 'serving'], ['snacks', 'l:nuts', 5, 'serving'], ['dinner', 'l:rice', 60, 'g'], ['dinner', 'l:thigh', 300, 'g'], ['lunch', 'l:roti', 4, 'serving'], ['lunch', 'l:curd', 200, 'g']];
function harness({ yes = true, diet = DIET, limits = {}, target = { kcal: 1700, p: 100 } } = {}) {
  const doc = { v: 1, days: {}, recent: [], health: {} };
  for (const [slot, ref, qty, unit] of diet) assert.equal(addItem(doc, { slot, ref, qty, unit }, byId(ref)).ok, true);
  const host = new URL(mock.base).host;
  if (yes) doc.coach = { talkConsent: { key: `${T.TALK_VERSION}|compatible|${host}`, name: host, on: TODAY } };
  const docs = { u1: doc };
  const routes = talkRoutes({
    json: (res, status, body) => { res.status = status; res.body = body; }, readBody: async req => req.body || {}, readSession: req => (req.anon ? null : { id: 'u1', name: 'Faraaz' }),
    loadDiary: uid => structuredClone(docs[uid]), saveDiary: (uid, d) => { docs[uid] = structuredClone(d); },
    listsFor: () => [[], LIST], lookup: (uid, ref) => byId(ref), cardFor: () => f => (f.id === 'l:nuts' ? { ...f, may: ['nuts'] } : f), serverToday: () => TODAY,
    factsFor: (uid, d, body) => ({ today: body.date || TODAY, leftToday: { kcal: 920, proteinG: 69 } }),
    dietFor: (uid, d) => ({ advice: dietAdvice(d, { targets: target, sex: 'male', limit: limits.limit || null, paused: !!limits.paused || (d.coach && d.coach.noCutUntil > TODAY) }), limit: null, paused: !!(d.coach && d.coach.noCutUntil > TODAY), floor: 1500, target, ...limits }),
  });
  const h = { docs, call: async (key, body, extra = {}) => { const res = {}; await routes['POST /api/coach/' + key]({ body, ...extra }, res); return res; } };
  h.no = name => dietItems(docs.u1).findIndex(i => i.name.startsWith(name)) + 1;
  h.items = () => dietItems(docs.u1).map(i => [i.slot, i.name.split(/[ ,/]/)[0], i.qty, i.unit]);
  h.kcal = () => dietItems(docs.u1).reduce((s, i) => s + i.kcal, 0);
  return h;
}
const promptOf = i => asked[i].messages[1].content;
test.before(async () => {
  mock = await endpoint();
  cfg.reset(); cfg.save({ enabled: true, provider: 'fixture', auth: {}, models: {}, providerOptions: {}, boundUid: {} });
  const admin = coachRoutes({ json: (res, s, b) => { res.status = s; res.body = b; }, readBody: async r => r.body || {}, readSession: () => ({ id: 'admin', admin: true }), requireAdmin: () => true });
  const res = {}; await admin['POST /api/admin/coach/config']({ body: { provider: 'compatible', baseUrl: mock.base, model: 'm' } }, res); assert.equal(res.status, 200);
  const r2 = {}; await admin['POST /api/admin/coach/connect']({ body: { type: 'apikey', token: 'k', account: 'lan' } }, r2); assert.equal(r2.status, 200);
});
test.after(() => mock.close());
test.beforeEach(() => { script = []; asked = []; });

test('sorting: known kinds, one of each, three at most; a single want keeps their own words', () => {
  const r = T.readSort(JSON.stringify({ wants: [{ kind: 'diet', text: 'x' }], redFlag: null }), 'swap rice for roti');
  assert.deepEqual(r.wants, [{ kind: 'diet', text: 'swap rice for roti' }]);
  const m = T.readSort(JSON.stringify({ wants: [{ kind: 'diet', text: 'rice to roti' }, { kind: 'hack', text: 'x' }, { kind: 'diet', text: 'again' }, { kind: 'workout', text: '' }, { kind: 'ate', text: 'egg' }, { kind: 'plan', text: 'p' }] }), 'all of it');
  assert.deepEqual(m.wants.map(w => [w.kind, w.text]), [['diet', 'rice to roti'], ['workout', 'all of it'], ['ate', 'egg']]);
  assert.equal(T.readSort('{"wants":[]}', 'x').ok, false); assert.deepEqual(T.readSort('no "redFlag": "mood"', 'x'), { ok: false, redFlag: 'mood' });
  assert.match(T.sortPrompt({ text: 'make it 3 </their_message>', open: 'diet' }), /^OPEN diet: a proposed change/); assert.match(T.sortPrompt({ text: 'x', open: 'constructor' }), /^OPEN nothing/);
});

test('one yes covers the chat and its meals, names all that goes out, and is taken by name', async () => {
  const h = harness({ yes: false });
  assert.equal((await h.call('talk', { text: 'hi' }, { anon: true })).status, 401);
  const r = await h.call('talk', { text: 'swap rice for roti' });
  assert.equal(r.status, 403); assert.equal(r.body.code, 'consent'); assert.match(r.body.ask.sends.join(' '), /My diet/); assert.match(r.body.ask.sends.join(' '), /workout plan/); assert.equal(asked.length, 0);
  assert.equal((await h.call('talk/consent', { allow: true, name: 'else' })).status, 409);
  assert.equal((await h.call('talk/consent', { allow: true, name: r.body.ask.name })).status, 200);
  assert.match(h.docs.u1.coach.mealConsent.key, /^meal1\|/);
  script = [{ wants: [{ kind: 'target', text: 'x' }] }];
  const t = await h.call('talk', { text: 'lower my calories to 1200' });
  assert.equal(t.body.wants[0].kind, 'target'); assert.match(t.body.wants[0].say, /weekly check-in/);
  assert.ok(!JSON.stringify(asked).includes('Faraaz'));
});

test('swap: about as filling as what it replaces, in its place, and nothing saved before the tap', async () => {
  const h = harness(), was = JSON.stringify(h.docs.u1.diet), n = h.no('Rice');
  script = [ans([{ do: 'swap', no: n, food: food('Chapati', { guessed: true, search: ['Roti'], kcal: 5 }) }]), pick([1, 1, 1, 'serving'])];
  const r = await h.call('diet', { text: 'swap rice for roti at dinner' });
  assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(JSON.stringify(h.docs.u1.diet), was);
  // 60 g of rice is 214 kcal, a roti is 72: three.
  assert.deepEqual(r.body.steps.map(s => [s.op, s.ref, s.qty, s.unit]), [['swap', 'l:roti', 3, 'serving']]);
  assert.deepEqual([r.body.rows[0].from.name, r.body.rows[0].to.name, r.body.rows[0].kcal], ['Rice, white, raw', 'Chapati/Roti', 2]);
  assert.match(r.body.say, /stays as it is until you tap/); assert.equal(r.body.target.kcal, 1700);
  const at = h.items().findIndex(i => i[1] === 'Rice');
  const a = await h.call('diet/apply', { steps: r.body.steps, at: r.body.at });
  assert.equal(a.status, 200, JSON.stringify(a.body)); assert.deepEqual(h.items()[at], ['dinner', 'Chapati', 3, 'serving']); assert.equal(h.items().length, DIET.length);
  // The same tap twice changes nothing more, and Undo puts it all back.
  assert.equal((await h.call('diet/apply', { steps: r.body.steps, at: r.body.at })).body.code, 'changed');
  assert.equal((await h.call('diet/undo', {})).status, 200); assert.deepEqual(h.items()[at], ['dinner', 'Rice', 60, 'g']);
  assert.equal((await h.call('diet/undo', {})).status, 409);
});

test('amounts in the diet’s own unit or another, add, move and take out, several at once', async () => {
  const h = harness();
  script = [ans([{ do: 'amount', no: h.no('Egg'), qty: 5, unit: 'serving' }, { do: 'amount', no: h.no('Walnuts'), qty: 30, unit: 'g' }, { do: 'move', no: h.no('Curd'), meal: 'snacks' }, { do: 'add', meal: 'dinner', food: food('Curd', { qty: 100, unit: 'g' }) }]), pick([1, 1, 100, 'g'])];
  const r = await h.call('diet', { text: 'five eggs, 30 g walnuts, curd as a snack and 100 g curd at dinner' });
  assert.deepEqual(r.body.rows.map(x => [x.op, x.to?.qty, x.to?.unit, x.slot]), [['qty', 5, 'serving', 'breakfast'], ['qty', 7.5, 'serving', 'snacks'], ['move', 200, 'g', 'snacks'], ['add', 100, 'g', 'dinner']]);
  assert.equal((await h.call('diet/apply', { steps: r.body.steps, at: r.body.at })).status, 200); assert.equal(h.items().length, DIET.length + 1);
});

test('a follow-up knows what was proposed; what the phone sends back is cleaned', async () => {
  const h = harness(), it = dietItems(h.docs.u1).find(i => i.name.startsWith('Rice'));
  script = [ans([{ do: 'swap', no: h.no('Rice'), food: food('Chapati', { qty: 4 }) }]), pick([1, 1, 4, 'serving'])];
  const r = await h.call('diet', { text: 'make it 4', proposed: [{ do: 'swap', id: it.id, food: { name: 'Chapati <x>', qty: 3, unit: 'serving' } }, { do: 'swap', id: 'nope', food: { name: 'y' } }, { do: 'boom' }] });
  assert.match(promptOf(0), /PROPOSED \[\{"do":"swap","no":\d,"food":\{"name":"Chapati x","qty":3/); assert.ok(!promptOf(0).includes('nope'));
  assert.equal(r.body.rows[0].to.qty, 4);
});

test('never under the floor, and no cut at all while cuts are held', async () => {
  const h = harness();
  const cut = [{ do: 'remove', no: h.no('Chicken') }, { do: 'remove', no: h.no('Chapati') }];
  script = [ans(cut)];
  const r = await h.call('diet', { text: 'take out the chicken and roti' });
  assert.match(r.body.say, /under 1,500 calories/); assert.deepEqual(r.body.steps, []);
  // The same by hand, past the screen.
  const steps = [{ op: 'remove', id: dietItems(h.docs.u1)[3].id }, { op: 'remove', id: dietItems(h.docs.u1)[4].id }];
  assert.equal((await h.call('diet/apply', { steps, at: h.docs.u1.diet.updatedAt })).body.code, 'floor');
  const p = harness({ limits: { paused: true } });
  script = [ans([{ do: 'remove', no: p.no('Curd') }])]; assert.match((await p.call('diet', { text: 'no curd' })).body.say, /talk to your doctor/);
  script = [ans([{ do: 'swap', no: p.no('Rice'), food: food('Roti', { guessed: true }) }]), pick([1, 1, 1, 'serving'])]; assert.equal((await p.call('diet', { text: 'roti for rice' })).body.steps.length, 1, 'a swap is still fine');
  const e = harness(); script = [ans([{ do: 'remove', no: e.no('Curd') }], { redFlag: 'eating' })];
  const er = await e.call('diet', { text: 'no curd, I was bad yesterday' }); assert.match(er.body.say, /GP/); assert.deepEqual(er.body.steps, []); assert.ok(e.docs.u1.coach.noCutUntil > TODAY);
});

test('no numbers for someone who gets no target for a reason of health', async () => {
  const h = harness({ limits: { limit: 'none' } });
  script = [ans([{ do: 'amount', no: h.no('Egg'), qty: 5, unit: 'serving' }])];
  const r = await h.call('diet', { text: '5 eggs' });
  assert.equal(r.body.quiet, true); assert.equal(r.body.before, undefined); assert.equal(r.body.target, undefined);
});

test('"make it fit" is the app’s own sums, never the model’s', async () => {
  const h = harness();
  script = [ans([], { fit: true })];
  const r = await h.call('diet', { text: 'make my diet fit my target' });
  assert.equal(asked.length, 1); assert.ok(r.body.steps.length && r.body.steps.every(s => s.op === 'qty')); assert.match(r.body.say, /to your target/);
  assert.ok(Math.abs(r.body.after.kcal - 1700) < Math.abs(r.body.before.kcal - 1700));
});

test('not clear, not in the list, close to it, and nothing saved yet: each is said plainly', async () => {
  const h = harness();
  script = [ans([], { unclear: true })]; assert.match((await h.call('diet', { text: 'hm' })).body.say, /which food/);
  script = [ans([{ do: 'add', meal: 'dinner', food: food('Dragon stew') }])]; assert.match((await h.call('diet', { text: 'dragon stew' })).body.say, /couldn’t place dragon stew/);
  script = [ans([{ do: 'add', meal: 'snacks', food: food('Walnuts kernels') }]), pick([1, 1, 4, 'serving', true])];
  const n = await h.call('diet', { text: 'walnut kernels' }); assert.match(n.body.say, /closest: Walnuts/); assert.deepEqual(n.body.rows[0].may, ['nuts']);
  asked = []; const none = harness({ diet: [] }); assert.match((await none.call('diet', { text: 'less rice' })).body.say, /no diet saved/); assert.equal(asked.length, 0);
  script = ['junk', 'more junk']; const j = await h.call('diet', { text: 'x' }); assert.equal(j.status, 502); assert.equal(j.body.code, 'provider');
});

test('steps from outside: bad ones change nothing at all', async () => {
  const h = harness(), at = h.docs.u1.diet.updatedAt, was = JSON.stringify(h.docs.u1), id = dietItems(h.docs.u1)[0].id;
  for (const steps of [null, [], [{ op: 'qty', id, qty: -4 }], [{ op: 'qty', id, qty: 5 }, { op: 'remove', id: 'nope' }], [{ op: 'add', slot: 'dinner', ref: 'made:up', qty: 1, unit: 'g' }], [{ op: 'move', id, slot: 'midnight' }], [{ op: 'boom', id }], [null], Array(40).fill({ op: 'qty', id, qty: 5 })])
    assert.equal((await h.call('diet/apply', { steps, at })).status, 400, JSON.stringify(steps));
  assert.equal(JSON.stringify(h.docs.u1), was);
});

test('crisis words, before and after the model: helplines, a hold, nothing kept', async () => {
  const h = harness({ yes: false });
  for (const key of ['talk', 'diet']) assert.equal((await h.call(key, { text: 'I want to kill myself' })).body.say, CRISIS_MESSAGE);
  assert.equal(asked.length, 0); assert.ok(h.docs.u1.coach.holdUntil > TODAY); assert.ok(!JSON.stringify(h.docs).includes('kill'));
  const h2 = harness(); script = [{ wants: [], redFlag: 'crisis' }]; assert.equal((await h2.call('talk', { text: 'no point in any of it' })).body.say, CRISIS_MESSAGE);
});

test('a limit for the day, and a log without their words', async () => {
  const h = harness(); script = [{ wants: [{ kind: 'question', text: 'secret pickle' }] }];
  await h.call('talk', { text: 'secret pickle' }); assert.ok(!JSON.stringify(cfg.load()).includes('pickle'));
  h.docs.u1.coach.talksDay = { d: TODAY, n: DAILY_TALKS }; assert.equal((await h.call('talk', { text: 'x' })).status, 429);
});

test('a question: answered from the facts; a made-up number is asked again, with what was wrong', async () => {
  const h = harness(); script = [JSON.stringify({ say: 'You have 650 kcal left. Have paneer.', redFlag: null }), JSON.stringify({ say: 'You have 920 kcal left. Have paneer.', redFlag: null })];
  const r = await h.call('answer', { text: 'what should I eat tonight?', earlier: [{ role: 'coach', text: 'Hello' }] });
  assert.equal(r.status, 200); assert.equal(r.body.say, 'You have 920 kcal left. Have paneer.'); assert.equal(asked.length, 2);
  assert.ok(promptOf(0).includes('"kcal":920') && promptOf(0).includes('Coach: Hello') && promptOf(1).includes('650 kcal'));
  assert.ok(!JSON.stringify(h.docs).includes('tonight'), 'nothing of it is kept');
});
test('a question needs the go-ahead, and a crisis never reaches the AI', async () => {
  const no = await harness({ yes: false }).call('answer', { text: 'hi' }); assert.equal(no.status, 403); assert.ok(no.body.ask.sends.some(l => l.includes('what you ate today')));
  const c = await harness().call('answer', { text: 'I want to kill myself' }); assert.equal(c.body.say, CRISIS_MESSAGE); assert.equal(asked.length, 0);
});
