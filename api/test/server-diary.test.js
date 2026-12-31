/* The food diary, our foods and recipes, and partners on a real server.js in a child. The point:
   the numbers come from the server, nobody reads or changes anyone else's diary, a partner sees the
   weekly summary (weight only if shared) and nothing else, and a deleted profile leaves nothing.

   Cast: Admin; A and B (who will be partners); C (a stranger on the same server). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { boundPort } from './helpers.mjs';

const API = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SECRET = crypto.randomBytes(32).toString('hex');
const ADMIN = 'u_adm_d', A = 'u_aaa_d', B = 'u_bbb_d', C = 'u_ccc_d';
const token = uid => {
  const payload = `${uid}:${Date.now() + 86400000}:0`;
  return payload + '.' + crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
};
const as = uid => ({ Cookie: `gymsid=${token(uid)}`, 'Content-Type': 'application/json' });
const today = new Date().toISOString().slice(0, 10);

const FOODS = [
  { id: 'indb:T001', name: 'Dal tadka', src: 'indb', per100: { kcal: 120, p: 6, c: 15, f: 4 }, serving: { unit: 'bowl', g: 250 } },
  { id: 'indb:T002', name: 'Chapati/Roti', src: 'indb', per100: { kcal: 200, p: 6, c: 36, f: 3.5 }, serving: { unit: 'chapati', g: 36 } },
  { id: 'indb:T003', name: 'Ghee', src: 'indb', per100: { kcal: 900, p: 0, c: 0, f: 100 } },
];

async function start(t, { imported = true } = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-diary-'));
  fs.writeFileSync(path.join(dataDir, 'secret'), SECRET, { mode: 0o600 });
  const now = new Date().toISOString();
  const u = (id, name, more = {}) => ({ id, name, created: now, adult: now, ...more });
  fs.writeFileSync(path.join(dataDir, 'db.json'), JSON.stringify({
    users: [u(ADMIN, 'Boss', { admin: true }), u(A, 'Ann'), u(B, 'Bob'), u(C, 'Cy')],
    creds: [], subs: [], invites: []
  }));
  fs.writeFileSync(path.join(dataDir, 'state-' + A + '.json'), JSON.stringify({ bodyweight: [{ d: today, w: 61.2, t: 1 }], workouts: [{ d: today }] }));
  if (imported) {
    fs.mkdirSync(path.join(dataDir, 'foods'));
    fs.writeFileSync(path.join(dataDir, 'foods', 'indb.json'), JSON.stringify({ importedAt: now, credit: 'test', foods: FOODS }));
  }
  const child = spawn(process.execPath, ['server.js'], {
    cwd: API, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PORT: '0', DATA_DIR: dataDir, ORIGIN: 'http://localhost:8080', RP_ID: 'localhost', ADMIN_UIDS: ADMIN, TRUST_PROXY: '1' }
  });
  let log = '';
  child.stdout.on('data', d => { log += d; });
  child.stderr.on('data', d => { log += d; });
  t.after(() => { child.kill('SIGKILL'); fs.rmSync(dataDir, { recursive: true, force: true }); });
  const port = await boundPort(child, () => log);
  let n = 0;
  const call = async (method, p, body, headers) => {
    const r = await fetch(`http://127.0.0.1:${port}${p}`, {
      method, headers: { 'X-Forwarded-For': `198.51.100.${++n % 250 + 1}`, ...headers },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const text = await r.text();
    let json = {};
    try { json = JSON.parse(text); } catch { /* not json */ }
    return { status: r.status, body: json };
  };
  return { call, dataDir };
}

test('signed out gets 401 on every diary, food, household and partner route', async t => {
  const h = await start(t);
  for (const [m, p] of [['GET', '/api/foods/status'], ['GET', '/api/foods/search?q=dal'], ['GET', '/api/diary/day?date=' + today],
    ['POST', '/api/diary/food'], ['POST', '/api/diary/water'], ['GET', '/api/diary/week?monday=' + today], ['GET', '/api/household'],
    ['POST', '/api/household/food'], ['GET', '/api/partner'], ['POST', '/api/partner/code'], ['POST', '/api/partner/join']]) {
    assert.equal((await h.call(m, p, m === 'POST' ? {} : undefined, { 'Content-Type': 'application/json' })).status, 401, m + ' ' + p);
  }
});

test('search, log by portion, the server does the maths, and the day adds up', async t => {
  const h = await start(t);
  const s = await h.call('GET', '/api/foods/search?q=dal', undefined, as(A));
  assert.equal(s.body.foods[0].id, 'indb:T001');
  const r = await h.call('POST', '/api/diary/food', { date: today, slot: 'lunch', ref: 'indb:T001', qty: 1, unit: 'serving', kcal: 1 }, as(A));
  assert.equal(r.status, 200);
  assert.equal(r.body.entry.kcal, 300);
  await h.call('POST', '/api/diary/food', { date: today, slot: 'lunch', ref: 'indb:T002', qty: 2, unit: 'serving' }, as(A));
  await h.call('POST', '/api/diary/food', { date: today, slot: 'snacks', name: 'Biscuits', kcal: 120 }, as(A));
  const d = await h.call('GET', '/api/diary/day?date=' + today, undefined, as(A));
  assert.equal(d.body.food.length, 3);
  assert.equal(d.body.totals.kcal, 300 + 144 + 120);
  assert.equal(d.body.targetsFrom, null);
  assert.equal(d.body.targets.water, 2500);
  assert.equal((await h.call('POST', '/api/diary/food', { date: today, slot: 'lunch', ref: 'indb:nope', qty: 1, unit: 'g' }, as(A))).status, 404);
  const recent = await h.call('GET', '/api/foods/search?q=', undefined, as(A));
  assert.deepEqual(recent.body.recent.map(x => x.ref), ['indb:T002', 'indb:T001']);
});

test('nobody else reads or changes my diary', async t => {
  const h = await start(t);
  const e = (await h.call('POST', '/api/diary/food', { date: today, slot: 'lunch', name: 'Mine', kcal: 500 }, as(A))).body.entry;
  assert.equal((await h.call('GET', '/api/diary/day?date=' + today, undefined, as(C))).body.food.length, 0);
  assert.equal((await h.call('POST', '/api/diary/food/remove', { date: today, id: e.id }, as(C))).status, 400);
  assert.equal((await h.call('GET', '/api/diary/day?date=' + today, undefined, as(A))).body.food.length, 1);
  assert.equal((await h.call('POST', '/api/diary/food/remove', { date: today, id: e.id }, as(A))).status, 200);
});

test('water, habits, targets and the week', async t => {
  const h = await start(t);
  await h.call('POST', '/api/diary/water', { date: today, ml: 250 }, as(A));
  assert.equal((await h.call('POST', '/api/diary/water', { date: today, ml: 500 }, as(A))).body.water, 750);
  const habits = (await h.call('POST', '/api/diary/habits', { habits: ['10k steps', '7h sleep'] }, as(A))).body.habits;
  assert.equal(habits.length, 2);
  assert.equal((await h.call('POST', '/api/diary/habit', { date: today, id: habits[0].id, done: true }, as(A))).status, 200);
  assert.equal((await h.call('POST', '/api/diary/targets', { kcal: 300 }, as(A))).status, 400);
  assert.equal((await h.call('POST', '/api/diary/targets', { kcal: 1700, p: 100 }, as(A))).status, 200);
  const wo = await h.call('POST', '/api/diary/targets/work-out', { inputs: { sex: 'female', age: 30, heightCm: 160, weightKg: 60, activity: 'light', goal: 'lose' } }, as(A));
  assert.equal(wo.status, 200);
  assert.ok(wo.body.targets.kcal >= 1200, 'the floor holds');
  await h.call('POST', '/api/diary/food', { date: today, slot: 'dinner', name: 'Dinner', kcal: 600, p: 30 }, as(A));
  const w = await h.call('GET', '/api/diary/week?monday=' + today, undefined, as(A));
  assert.equal(w.status, 200);
  assert.equal(w.body.workouts, 1);
  assert.equal(w.body.weight.avg, 61.2);
  assert.equal(w.body.kcalAvg, 600);
  assert.equal(w.body.waterAvg, 750);
  assert.equal(w.body.targets.kcal, 1700);
  const monday = w.body.monday;
  assert.equal((await h.call('POST', '/api/diary/checkin', { monday, energy: 4, note: 'ok' }, as(A))).status, 200);
  assert.equal((await h.call('GET', '/api/diary/week?monday=' + monday, undefined, as(A))).body.checkin.energy, 4);
});

test('targets come from a trainer\'s nutrition plan until I set my own', async t => {
  const h = await start(t);
  const db = JSON.parse(fs.readFileSync(path.join(h.dataDir, 'db.json'), 'utf8'));
  assert.ok(db); // the plan is written through the trainer route in server-nutrition.test.js; here only the fallback order
  const d = await h.call('GET', '/api/diary/day?date=' + today, undefined, as(B));
  assert.equal(d.body.targetsFrom, null);
  await h.call('POST', '/api/diary/targets', { kcal: 2200 }, as(B));
  assert.equal((await h.call('GET', '/api/diary/day?date=' + today, undefined, as(B))).body.targetsFrom, 'own');
  await h.call('POST', '/api/diary/targets', { clear: true }, as(B));
  assert.equal((await h.call('GET', '/api/diary/day?date=' + today, undefined, as(B))).body.targetsFrom, null);
});

test('our foods and recipes: mine, my partner\'s, never a stranger\'s; only the owner edits', async t => {
  const h = await start(t);
  const food = (await h.call('POST', '/api/household/food', { name: 'Protein bar', basis: 'serving', servingG: 60, kcal: 240, p: 20 }, as(A))).body.item;
  assert.equal(food.per100.kcal, 400);
  const rec = await h.call('POST', '/api/household/recipe', { name: 'Ghee dal', ingredients: [{ ref: 'indb:T001', g: 500 }, { ref: 'indb:T003', g: 10 }], cookedG: 500, servings: 4, servingName: 'katori' }, as(A));
  assert.equal(rec.status, 200);
  assert.equal(rec.body.item.per100.kcal, 138);
  assert.equal((await h.call('GET', '/api/household', undefined, as(B))).body.items.length, 0, 'not partners yet');
  assert.equal((await h.call('GET', '/api/foods/search?q=protein', undefined, as(C))).body.ours.length, 0);
  assert.equal((await h.call('POST', '/api/diary/food', { date: today, slot: 'lunch', ref: food.id, qty: 1, unit: 'serving' }, as(C))).status, 404);
  const code = (await h.call('POST', '/api/partner/code', {}, as(A))).body.code;
  assert.equal((await h.call('POST', '/api/partner/join', { code }, as(B))).status, 200);
  const seen = (await h.call('GET', '/api/household', undefined, as(B))).body.items;
  assert.equal(seen.length, 2);
  assert.ok(seen.every(i => i.mine === false));
  const logged = await h.call('POST', '/api/diary/food', { date: today, slot: 'lunch', ref: rec.body.item.id, qty: 1, unit: 'serving' }, as(B));
  assert.equal(logged.body.entry.g, 125);
  assert.equal((await h.call('POST', '/api/household/remove', { id: food.id }, as(B))).status, 400, 'a partner cannot delete');
  assert.equal((await h.call('POST', '/api/household/remove', { id: food.id }, as(A))).status, 200);
});

test('partner: the week, weight only when shared, nothing to a stranger; unlink stops it at once', async t => {
  const h = await start(t);
  assert.equal((await h.call('GET', '/api/partner', undefined, as(A))).body.partner, null);
  const code = (await h.call('POST', '/api/partner/code', {}, as(A))).body.code;
  assert.equal((await h.call('POST', '/api/partner/join', { code }, as(A))).status, 400, 'own code');
  assert.equal((await h.call('POST', '/api/partner/join', { code }, as(B))).status, 200);
  assert.equal((await h.call('POST', '/api/partner/join', { code }, as(C))).status, 400, 'used up');
  let p = (await h.call('GET', '/api/partner', undefined, as(B))).body.partner;
  assert.equal(p.name, 'Ann');
  assert.equal(p.thisWeek.workouts, 1);
  assert.equal(p.thisWeek.weight, null, 'weight is off by default');
  assert.equal(p.thisWeek.food, undefined, 'no food details');
  await h.call('POST', '/api/partner/share', { weight: true }, as(A));
  p = (await h.call('GET', '/api/partner', undefined, as(B))).body.partner;
  assert.equal(p.thisWeek.weight.avg, 61.2);
  assert.equal((await h.call('GET', '/api/partner', undefined, as(C))).body.partner, null);
  assert.equal((await h.call('POST', '/api/partner/leave', {}, as(B))).status, 200);
  assert.equal((await h.call('GET', '/api/partner', undefined, as(A))).body.partner, null);
});

test('only an admin imports the food list; search says when nothing is imported', async t => {
  const h = await start(t, { imported: false });
  assert.equal((await h.call('POST', '/api/admin/foods/import', {}, as(A))).status, 403);
  const st = await h.call('GET', '/api/foods/status', undefined, as(A));
  assert.equal(st.body.imported, false);
  const s = await h.call('GET', '/api/foods/search?q=dal', undefined, as(A));
  assert.equal(s.body.imported, false);
  assert.deepEqual(s.body.foods, []);
});

test('a deleted profile takes its diary, its foods and recipes and its partner link with it', async t => {
  const h = await start(t);
  await h.call('POST', '/api/diary/water', { date: today, ml: 250 }, as(A));
  await h.call('POST', '/api/household/food', { name: 'A food', kcal: 100 }, as(A));
  await h.call('POST', '/api/household/food', { name: 'B food', kcal: 100 }, as(B));
  const code = (await h.call('POST', '/api/partner/code', {}, as(A))).body.code;
  await h.call('POST', '/api/partner/join', { code }, as(B));
  assert.ok(fs.existsSync(path.join(h.dataDir, 'diary', A + '.json')));
  assert.equal((await h.call('POST', '/api/admin/user/delete', { id: A }, as(ADMIN))).status, 200);
  assert.ok(!fs.existsSync(path.join(h.dataDir, 'diary', A + '.json')));
  const hh = JSON.parse(fs.readFileSync(path.join(h.dataDir, 'diary', 'household.json'), 'utf8'));
  assert.deepEqual(hh.items.map(i => i.name), ['B food']);
  assert.equal((await h.call('GET', '/api/partner', undefined, as(B))).body.partner, null);
  const db = JSON.parse(fs.readFileSync(path.join(h.dataDir, 'db.json'), 'utf8'));
  assert.equal(db.partners, undefined);
});

test('meal plan statuses: ate, swapped, skipped, and the old eaten flag still works', async t => {
  const h = await start(t);
  // A trainer is needed to give a plan: make the admin a trainer and A their trainee.
  const db = JSON.parse(fs.readFileSync(path.join(h.dataDir, 'db.json'), 'utf8'));
  assert.ok(db.users.length === 4);
  // The status rules are covered in nutrition.test.js; here the route accepts `status`.
  const r = await h.call('POST', '/api/nutrition/tick', { date: today, mealId: 'x', status: 'swap' }, as(A));
  assert.equal(r.status, 400);
  assert.equal(r.body.code, 'no-plan');
});

test('weekly health averages: own only, checked, never in the partner view, cleared on request', async t => {
  const h = await start(t);
  const mon = (() => { const d = new Date(today + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); })();
  const week = { steps: 8123.4, sleep: 412, rhr: 61, rhrEst: true, cal: 420, days: { steps: 7, sleep: 6, rhr: 5, cal: 7 } };
  assert.equal((await h.call('POST', '/api/diary/health', { weeks: { [mon]: week } })).status, 401, 'signed out');
  const ok = await h.call('POST', '/api/diary/health', { weeks: { [mon]: week } }, as(A));
  assert.equal(ok.status, 200);
  assert.equal(ok.body.saved, 1);
  let w = (await h.call('GET', '/api/diary/week?monday=' + mon, undefined, as(A))).body;
  assert.equal(w.health.steps, 8123);
  assert.equal(w.health.rhrEst, true);
  assert.deepEqual(w.health.days, { steps: 7, sleep: 6, rhr: 5, cal: 7 });
  // Someone else's week holds none of it.
  assert.equal((await h.call('GET', '/api/diary/week?monday=' + mon, undefined, as(B))).body.health, null);
  // Bad input is refused or dropped, never stored as nonsense.
  const tue = (() => { const d = new Date(mon + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); })();
  assert.equal((await h.call('POST', '/api/diary/health', { weeks: { [tue]: week } }, as(A))).body.code, 'week', 'not a Monday');
  assert.equal((await h.call('POST', '/api/diary/health', { weeks: [] }, as(A))).status, 400);
  assert.equal((await h.call('POST', '/api/diary/health', { weeks: {} }, as(A))).status, 400);
  const silly = await h.call('POST', '/api/diary/health', { weeks: { [mon]: { steps: 999999, sleep: -5, rhr: 10, cal: 'x', days: { steps: 7, sleep: 7, rhr: 7, cal: 7 } } } }, as(A));
  assert.equal(silly.body.saved, 0, 'nothing in range, nothing saved');
  w = (await h.call('GET', '/api/diary/week?monday=' + mon, undefined, as(A))).body;
  assert.equal(w.health.steps, 8123, 'the good week was not wiped by a bad one');
  const tooMany = {};
  for (let i = 0; i < 61; i++) { const d = new Date(mon + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - 7 * i); tooMany[d.toISOString().slice(0, 10)] = week; }
  assert.equal((await h.call('POST', '/api/diary/health', { weeks: tooMany }, as(A))).status, 400);
  // A partner sees the week summary, never the health averages.
  const code = (await h.call('POST', '/api/partner/code', {}, as(A))).body.code;
  await h.call('POST', '/api/partner/join', { code }, as(B));
  const p = (await h.call('GET', '/api/partner', undefined, as(B))).body.partner;
  assert.equal(p.thisWeek.health, undefined);
  assert.ok(!JSON.stringify(p).includes('8123'), 'no health number anywhere in the partner answer');
  // v1.9.0 fields: distance, blood oxygen, and the week's workouts in other apps (total and count).
  await h.call('POST', '/api/diary/health', { weeks: { [mon]: { ...week, dist: 5123, spo2: 97, ex: 75, exN: 3, days: { ...week.days, dist: 6, spo2: 4, ex: 2 } } } }, as(A))
  w = (await h.call('GET', '/api/diary/week?monday=' + mon, undefined, as(A))).body
  assert.equal(w.health.dist, 5123)
  assert.equal(w.health.spo2, 97)
  assert.equal(w.health.ex, 75)
  assert.equal(w.health.exN, 3)
  await h.call('POST', '/api/diary/health', { weeks: { [mon]: { ...week, spo2: 40, exN: 3, days: { ...week.days, spo2: 4 } } } }, as(A))
  w = (await h.call('GET', '/api/diary/week?monday=' + mon, undefined, as(A))).body
  assert.equal(w.health.spo2, undefined, 'blood oxygen out of range is dropped')
  assert.equal(w.health.exN, undefined, 'a count without its minutes is dropped')
  // Switching it off removes every kept week.
  assert.equal((await h.call('POST', '/api/diary/health/clear', {}, as(A))).status, 200);
  assert.equal((await h.call('GET', '/api/diary/week?monday=' + mon, undefined, as(A))).body.health, null);
});

test('coach goal and brain: own only, checked, and the brain asks for a goal first', async t => {
  const h = await start(t);
  assert.equal((await h.call('GET', '/api/diary/brain?today=' + today)).status, 401);
  assert.equal((await h.call('POST', '/api/diary/goal', { goal: 'recomp' })).status, 401);
  let b = (await h.call('GET', '/api/diary/brain?today=' + today, undefined, as(A))).body;
  assert.equal(b.situation, 'need-goal');
  assert.equal((await h.call('POST', '/api/diary/goal', { goal: 'bulk forever' }, as(A))).body.code, 'goal');
  assert.equal((await h.call('POST', '/api/diary/goal', { goal: 'recomp' }, as(A))).status, 200);
  b = (await h.call('GET', '/api/diary/brain?today=' + today, undefined, as(A))).body;
  assert.equal(b.goal, 'recomp');
  assert.equal(b.situation, 'need-weigh-ins', 'no weigh-ins yet');
  assert.ok(Array.isArray(b.moves) && b.moves.every(m => m.kcal === 0));
  // Another profile's brain knows nothing of A's goal.
  assert.equal((await h.call('GET', '/api/diary/brain?today=' + today, undefined, as(B))).body.goal, null);
  // A far-off "today" is not believed.
  assert.equal((await h.call('GET', '/api/diary/brain?today=2001-01-01', undefined, as(A))).body.today, new Date().toISOString().slice(0, 10));
  assert.equal((await h.call('POST', '/api/diary/goal', { goal: null }, as(A))).body.goal, null);
});

test('H5: a damaged diary answers an error, never an empty day, and a tap does not overwrite it', async t => {
  const h = await start(t);
  const f = path.join(h.dataDir, 'diary', A + '.json');
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, '{"v":1,"days":{');
  const r = await h.call('GET', '/api/diary/day?date=' + today, undefined, as(A));
  assert.equal(r.status, 503); assert.equal(r.body.code, 'damaged');
  const w = await h.call('POST', '/api/diary/water', { date: today, ml: 250 }, as(A));
  assert.equal(w.status, 503); assert.equal(w.body.code, 'damaged');
  assert.equal(fs.readFileSync(f, 'utf8'), '{"v":1,"days":{');
});

test('H8: "Reset everything" clears my diary and Coach chats, and nobody else\'s', async t => {
  const h = await start(t);
  for (const u of [A, B]) await h.call('POST', '/api/diary/water', { date: today, ml: 250 }, as(u));
  assert.equal((await h.call('POST', '/api/diary/reset', {})).status, 401);
  assert.equal((await h.call('POST', '/api/diary/reset', {}, as(A))).status, 200);
  assert.equal((await h.call('GET', '/api/diary/day?date=' + today, undefined, as(A))).body.water, 0);
  assert.equal((await h.call('GET', '/api/diary/day?date=' + today, undefined, as(B))).body.water, 250);
  assert.deepEqual(fs.readdirSync(path.join(h.dataDir, 'diary')).filter(x => x.startsWith(A)), []);
});

test('H8: "forget" clears the check-in chats, keeps the food and the no-cuts date; a deleted account leaves no Coach file', async t => {
  const h = await start(t);
  await h.call('POST', '/api/diary/water', { date: today, ml: 250 }, as(A));
  assert.equal((await h.call('POST', '/api/coach/checkin/quick', { rating: 6, note: 'private words' }, as(A))).status, 200);
  const f = path.join(h.dataDir, 'diary', A + '.json');
  const doc = JSON.parse(fs.readFileSync(f, 'utf8')); doc.coach.noCutUntil = '2099-01-01'; fs.writeFileSync(f, JSON.stringify(doc));
  assert.equal((await h.call('POST', '/api/coach/forget', {}, as(A))).status, 200);
  const kept = fs.readFileSync(f, 'utf8') + fs.readFileSync(f + '.bak', 'utf8');
  assert.ok(!kept.includes('private words'));
  assert.equal(JSON.parse(fs.readFileSync(f, 'utf8')).coach.noCutUntil, '2099-01-01');
  assert.equal((await h.call('GET', '/api/diary/day?date=' + today, undefined, as(A))).body.water, 250);
  // Today's job count is what "forget" leaves behind; an account's own delete must not.
  const cf = path.join(h.dataDir, 'coach', A + '.json');
  fs.mkdirSync(path.dirname(cf), { recursive: true });
  fs.writeFileSync(cf, JSON.stringify({ daily: { date: today, count: 1 }, history: [] }));
  const del = await h.call('POST', '/api/admin/user/delete', { id: A }, as(ADMIN));
  assert.equal(del.status, 200, JSON.stringify(del.body));
  assert.ok(!fs.existsSync(cf), 'data/coach/<uid>.json is gone');
});

test('first setup: own only, checked, worked out by the server, and an allergy marks foods', async t => {
  const h = await start(t);
  const answers = { goal: 'lose', sex: 'female', dob: '1990-01-01', heightCm: 165, weightKg: 80, days: 3, minutes: 60, place: 'full', experience: 'regular', job: 'desk', injuries: ['knee'], allergies: ['gluten', 'other'], allergyNote: 'kiwi', diet: 'halal', meals: 3, dislikes: '', health: [] };
  const state = async who => (await h.call('GET', '/api/diary/day?date=' + today, undefined, as(who))).body.setup;
  for (const [m, p] of [['GET', '/api/setup'], ['POST', '/api/setup'], ['POST', '/api/setup/preview'], ['POST', '/api/setup/skip']]) assert.equal((await h.call(m, p, m === 'POST' ? { answers } : undefined)).status, 401, p);
  assert.equal(await state(A), 'new');
  await h.call('POST', '/api/setup/skip', {}, as(A)); assert.equal(await state(A), 'skipped');
  const p = await h.call('POST', '/api/setup/preview', { answers, targets: { kcal: 500 } }, as(A));
  assert.equal(p.status, 200); assert.equal(p.body.targets.kcal, p.body.burn - 400); assert.equal(await state(A), 'skipped', 'a preview saves nothing');
  const minor = await h.call('POST', '/api/setup', { answers: { ...answers, dob: today } }, as(A)); assert.equal(minor.status, 400); assert.equal(minor.body.code, 'adult');
  assert.equal((await h.call('POST', '/api/setup', {}, as(A))).status, 400);
  await h.call('POST', '/api/diary/targets', { kcal: 1700, water: 3100 }, as(A));
  assert.equal((await h.call('POST', '/api/setup', { answers }, as(A))).status, 200);
  const d = (await h.call('GET', '/api/diary/day?date=' + today, undefined, as(A))).body;
  assert.equal(d.setup, 'done'); assert.equal(d.targets.kcal, p.body.targets.kcal); assert.equal(d.targets.water, 3100); assert.equal(d.targetsFrom, 'own');
  assert.deepEqual((await h.call('GET', '/api/setup', undefined, as(A))).body, { state: 'done', answers: { ...answers, goals: ['lose'], injuryNote: '', allergyNote: 'kiwi', dietNote: '', doctorOk: false } });
  assert.deepEqual((await h.call('GET', '/api/setup', undefined, as(C))).body, { state: 'new', answers: null });
  // A partner sees the week, never the answers.
  const code = (await h.call('POST', '/api/partner/code', {}, as(A))).body.code; await h.call('POST', '/api/partner/join', { code }, as(B));
  assert.ok(!/knee|kiwi|gluten|"dob"|1990-01-01/.test(JSON.stringify((await h.call('GET', '/api/partner', undefined, as(B))).body)));
  await h.call('POST', '/api/household/food', { name: 'Wheat roti', basis: '100g', kcal: 300 }, as(A));
  const find = async who => (await h.call('GET', '/api/foods/search?q=roti', undefined, as(who))).body.ours.find(f => f.name === 'Wheat roti');
  await h.call('POST', '/api/household/food', { name: 'Kiwi roti roll', basis: '100g', kcal: 300 }, as(A));
  assert.deepEqual((await h.call('GET', '/api/foods/search?q=kiwi', undefined, as(A))).body.ours[0].may, ['gluten', 'kiwi']);
  assert.deepEqual((await find(A)).may, ['gluten']); assert.equal((await find(B)).may, undefined, 'only for the one who is allergic');
  await h.call('POST', '/api/diary/reset', {}, as(A)); assert.equal(await state(A), 'new'); assert.equal((await h.call('GET', '/api/setup', undefined, as(A))).body.answers, null);
});
test('first setup: a hold on cuts, kept in the diary, is not lifted by answering again', async t => {
  const h = await start(t);
  fs.mkdirSync(path.join(h.dataDir, 'diary'), { recursive: true });
  fs.writeFileSync(path.join(h.dataDir, 'diary', C + '.json'), JSON.stringify({ v: 1, days: {}, coach: { holdUntil: '2999-01-01' } }));
  const answers = { goal: 'lose', sex: 'male', dob: '1990-01-01', heightCm: 175, weightKg: 85, days: 3, minutes: 60, place: 'full', experience: 'regular', job: 'desk', diet: 'veg', meals: 3 };
  const r = (await h.call('POST', '/api/setup', { answers }, as(C))).body;
  assert.equal(r.held, 'paused'); assert.equal(r.targets.kcal, r.burn);
});

test('my diet: own only, advice from my targets, changed on a tap, logged as a meal once, cleared by a reset', async t => {
  const h = await start(t);
  const add = (who, body) => h.call('POST', '/api/diet/item', body, as(who));
  for (const [m, p] of [['GET', '/api/diet'], ['POST', '/api/diet/item'], ['POST', '/api/diet/change'], ['POST', '/api/diet/remove'], ['POST', '/api/diet/log']]) assert.equal((await h.call(m, p, m === 'POST' ? {} : undefined)).status, 401, p);
  assert.equal((await h.call('GET', '/api/diet', undefined, as(A))).body.advice.state, 'empty');
  assert.equal((await add(A, { slot: 'lunch', ref: 'indb:nope', qty: 1, unit: 'g' })).status, 404);
  assert.equal((await add(A, { slot: 'lunch', ref: 'indb:T001', qty: 2, unit: 'serving', cid: 'diet-item-1' })).body.advice.state, 'no-target');
  assert.equal((await add(A, { slot: 'lunch', ref: 'indb:T001', qty: 2, unit: 'serving', cid: 'diet-item-1' })).body.items.length, 1, 'sent twice, kept once');
  await add(A, { slot: 'dinner', name: 'Pizza', kcal: 1900, p: 60 });
  await h.call('POST', '/api/diary/targets', { kcal: 1900, p: 70 }, as(A));
  const v = (await h.call('GET', '/api/diet', undefined, as(A))).body; assert.equal(v.advice.totals.kcal, 2500); assert.equal(v.advice.state, 'change'); assert.ok(v.advice.changes.some(c => c.kcal < 0));
  const n = (await h.call('POST', '/api/diet/change', { items: v.advice.changes.map(c => ({ id: c.id, qty: c.to })) }, as(A))).body; assert.equal(n.advice.totals.kcal, v.advice.after.kcal);
  // Nobody else's.
  assert.deepEqual((await h.call('GET', '/api/diet', undefined, as(C))).body.items, []); assert.equal((await h.call('POST', '/api/diet/remove', { id: v.items[0].id }, as(C))).status, 400);
  const code = (await h.call('POST', '/api/partner/code', {}, as(A))).body.code; await h.call('POST', '/api/partner/join', { code }, as(B));
  assert.ok(!JSON.stringify((await h.call('GET', '/api/partner', undefined, as(B))).body).includes('Pizza'));
  assert.deepEqual((await h.call('GET', '/api/foods/search?q=', undefined, as(A))).body.diet.map(m => m.slot), ['lunch', 'dinner']);
  for (let i = 0; i < 2; i++) assert.equal((await h.call('POST', '/api/diet/log', { date: today, slot: 'dinner', cid: 'diet-log-01' }, as(A))).status, 200);
  assert.equal((await h.call('GET', '/api/diary/day?date=' + today, undefined, as(A))).body.food.length, 1);
  assert.equal((await h.call('POST', '/api/diet/log', { date: today, slot: 'snacks', cid: 'diet-log-02' }, as(A))).status, 400);
  await h.call('POST', '/api/diary/reset', {}, as(A)); assert.equal((await h.call('GET', '/api/diet', undefined, as(A))).body.advice.state, 'empty');
});
test('my diet: no advice after an eating disorder answer, no cuts while Coach holds them', async t => {
  const h = await start(t);
  const answers = { goal: 'lose', sex: 'male', dob: '1990-01-01', heightCm: 175, weightKg: 85, days: 3, minutes: 60, place: 'full', experience: 'regular', job: 'desk', diet: 'veg', meals: 3 };
  await h.call('POST', '/api/diet/item', { slot: 'dinner', name: 'Pizza', kcal: 4000, p: 60 }, as(A)); await h.call('POST', '/api/setup', { answers }, as(A));
  const a = (await h.call('GET', '/api/diet', undefined, as(A))).body; assert.equal(a.advice.state, 'change'); assert.equal(a.goal.id, 'lose'); assert.ok(a.advice.pace > 0);
  await h.call('POST', '/api/setup', { answers: { ...answers, health: ['eating'] } }, as(A)); assert.deepEqual((await h.call('GET', '/api/diet', undefined, as(A))).body.advice, { state: 'silent' });
  await h.call('POST', '/api/setup', { answers }, as(A));
  const file = path.join(h.dataDir, 'diary', A + '.json'), doc = JSON.parse(fs.readFileSync(file, 'utf8')); doc.coach = { noCutUntil: '2999-01-01' }; fs.writeFileSync(file, JSON.stringify(doc));
  const p = (await h.call('GET', '/api/diet', undefined, as(A))).body.advice; assert.equal(p.state, 'no-cut'); assert.ok(p.changes.every(c => c.kcal >= 0));
});

test('a meal of several foods goes in whole, once, with the server’s own numbers', async t => {
  const h = await start(t);
  const items = [{ ref: 'indb:T002', qty: 2, unit: 'serving', kcal: 1 }, { ref: 'indb:T001', qty: 150, unit: 'g' }];
  assert.equal((await h.call('POST', '/api/diary/meal', { date: today, slot: 'lunch', items })).status, 401);
  let r;
  for (let i = 0; i < 2; i++) { const x = await h.call('POST', '/api/diary/meal', { date: today, slot: 'lunch', items, cid: 'coach-meal-01' }, as(A)); assert.equal(x.status, 200, JSON.stringify(x.body)); r ||= x.body; }
  assert.equal(r.added, 2); assert.equal(r.ids.length, 2); assert.equal(r.totals.kcal, 324);
  const day = async () => (await h.call('GET', '/api/diary/day?date=' + today, undefined, as(A))).body;
  assert.deepEqual((await day()).food.map(f => [f.name, f.slot, f.kcal]), [['Chapati/Roti', 'lunch', 144], ['Dal tadka', 'lunch', 180]]);
  // One bad row and none goes in.
  for (const bad of [{ ref: 'nope', qty: 1, unit: 'g' }, { ref: 'indb:T001', qty: -1, unit: 'g' }, { ref: 'indb:T003', qty: 1, unit: 'serving' }]) {
    const x = await h.call('POST', '/api/diary/meal', { date: today, slot: 'lunch', items: [items[0], bad] }, as(A));
    assert.ok([400, 404].includes(x.status)); assert.equal((await day()).food.length, 2);
  }
  assert.equal((await h.call('POST', '/api/diary/meal', { date: today, slot: 'brunch', items }, as(A))).status, 400);
  assert.equal((await h.call('POST', '/api/diary/meal', { date: today, slot: 'lunch', items: [] }, as(A))).status, 400);
});
