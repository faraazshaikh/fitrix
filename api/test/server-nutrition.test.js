/* Nutrition plans on a real server.js in a child (docs/dev/trainers-nutrition.md). The point is the
   same as for trainers: a trainer reaches their own trainees and nothing else, the numbers come from
   the server and not from the request, the safety limits cannot be argued with, and the trainee
   only ever reads and ticks their own plan.

   Cast: Admin (not a trainer); trainers T1 and T2; A is T1's trainee, W is T1's trainee who has not
   yet seen who their trainer is, B is T2's, C has no trainer. */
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
const ADMIN = 'u_adm_n', T1 = 'u_tr1_n', T2 = 'u_tr2_n', A = 'u_aaa_n', W = 'u_www_n', B = 'u_bbb_n', C = 'u_ccc_n';
const token = uid => {
  const payload = `${uid}:${Date.now() + 86400000}:0`;
  return payload + '.' + crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
};
const as = uid => ({ Cookie: `gymsid=${token(uid)}`, 'Content-Type': 'application/json' });
const today = new Date().toISOString().slice(0, 10);

async function start(t) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-nutrition-'));
  fs.writeFileSync(path.join(dataDir, 'secret'), SECRET, { mode: 0o600 });
  const now = new Date().toISOString();
  const u = (id, name, more = {}) => ({ id, name, created: now, adult: now, ...more });
  fs.writeFileSync(path.join(dataDir, 'db.json'), JSON.stringify({
    users: [
      u(ADMIN, 'Boss', { admin: true }), u(T1, 'Tara', { trainer: true }), u(T2, 'Tom', { trainer: true }),
      u(A, 'Ann', { trainerId: T1, trainerAck: T1 }), u(W, 'Wes', { trainerId: T1 }),
      u(B, 'Bob', { trainerId: T2, trainerAck: T2 }), u(C, 'Cy')
    ],
    creds: [], subs: [], invites: []
  }));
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
  const raw = async (method, p, body, headers) => {
    const r = await fetch(`http://127.0.0.1:${port}${p}`, {
      method, headers: { 'X-Forwarded-For': `198.51.100.${++n % 250 + 1}`, ...headers },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    return { status: r.status, text: await r.text() };
  };
  const call = async (...a) => { const r = await raw(...a); let body = {}; try { body = JSON.parse(r.text); } catch { /* not json */ } return { status: r.status, body }; };
  return { call, raw, dataDir };
}

const inputs = (over = {}) => ({ sex: 'female', age: 28, heightCm: 165, weightKg: 70, activity: 'light', goal: 'lose', ...over });
const meals = () => [{ name: 'Breakfast', items: ['oats', 'banana'] }, { name: 'Dinner', items: ['dal', 'rice', 'salad'], kcal: 600 }];
const give = (h, who, id, over = {}) => h.call('POST', '/api/trainer/trainee/nutrition', { id, inputs: inputs(), note: 'No peanuts', meals: meals(), ...over }, as(who));
const read = (h, who, id) => h.call('GET', '/api/trainer/trainee/nutrition?id=' + id, undefined, as(who));

test('who may give a plan: only the trainee\'s own trainer, one answer for every other case', async t => {
  const h = await start(t);
  const wrong = [
    await give(h, T2, A),                                 // another trainer's trainee
    await give(h, T1, C),                                 // nobody's trainee
    await give(h, T1, 'u_does_not_exist'),
    await give(h, T1, T1),                                // oneself
    await give(h, ADMIN, A),                              // an admin who is not their trainer
    await give(h, A, B),                                  // a trainee
  ];
  for (const r of wrong) { assert.equal(r.status, 404); assert.deepEqual(r.body, { error: 'not found' }); }
  assert.equal((await h.call('POST', '/api/trainer/trainee/nutrition', { id: A, inputs: inputs(), meals: meals() })).status, 401);
  assert.equal((await h.call('GET', '/api/trainer/trainee/nutrition?id=' + B, undefined, as(T1))).status, 404);
  assert.equal((await h.call('POST', '/api/trainer/trainee/nutrition/remove', { id: B }, as(T1))).status, 404);
  const ok = await give(h, T1, A);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.plan.by, 'Tara');
  // Nothing was written for the ones that were refused.
  assert.equal((await h.call('GET', '/api/nutrition', undefined, as(B))).body.plan, null);
  assert.equal((await h.call('GET', '/api/nutrition', undefined, as(C))).body.plan, null);
});

test('the server works out the numbers; anything the client says about them is ignored', async t => {
  const h = await start(t);
  const r = await give(h, T1, A, { targets: { kcal: 99999 }, trainerId: 'evil', by: 'evil', v: 50, plan: { targets: { kcal: 1 } } });
  assert.equal(r.status, 200);
  const prev = await h.call('POST', '/api/trainer/nutrition/preview', { inputs: inputs() }, as(T1));
  assert.equal(prev.status, 200);
  assert.deepEqual(r.body.plan.targets, prev.body.targets);
  assert.ok(r.body.plan.targets.kcal < 3000);
  assert.equal(r.body.plan.by, 'Tara');
  assert.equal(r.body.plan.v, 1);
  assert.equal((await give(h, T1, A, { note: 'v2' })).body.plan.v, 2);
});

test('the safety limits refuse with a code, and a refused plan leaves the old one', async t => {
  const h = await start(t);
  await give(h, T1, A);
  const tooLow = await give(h, T1, A, { inputs: inputs({ age: 60, heightCm: 150, weightKg: 45, activity: 'none', goal: 'lose' }) });
  assert.equal(tooLow.status, 400);
  assert.equal(tooLow.body.code, 'kcal-floor');
  const fast = await give(h, T1, A, { inputs: inputs({ sex: 'male', heightCm: 190, weightKg: 40, activity: 'extreme', goal: 'lose', adjust: -500 }) });
  assert.equal(fast.body.code, 'loss-rate');
  assert.equal((await give(h, T1, A, { inputs: inputs({ age: 12 }) })).body.code, 'age');
  assert.equal((await give(h, T1, A, { meals: [] })).body.code, 'meals');
  assert.equal((await give(h, T1, A, { meals: [{ name: 'x', items: [] }] })).body.code, 'meals');
  assert.equal((await read(h, T1, A)).body.plan.note, 'No peanuts');
  // The preview is for trainers only, and refuses the same things.
  assert.equal((await h.call('POST', '/api/trainer/nutrition/preview', { inputs: inputs() }, as(A))).status, 404);
  assert.equal((await h.call('POST', '/api/trainer/nutrition/preview', { inputs: inputs({ age: 60, heightCm: 150, weightKg: 45, activity: 'none' }) }, as(T1))).body.code, 'kcal-floor');
});

test('the trainee reads and ticks their own plan only', async t => {
  const h = await start(t);
  assert.equal((await h.call('GET', '/api/nutrition')).status, 401);
  assert.equal((await h.call('POST', '/api/nutrition/tick', { date: today, mealId: 'x', eaten: true })).status, 401);
  const plan = (await give(h, T1, A)).body.plan;
  const mine = await h.call('GET', '/api/nutrition', undefined, as(A));
  assert.equal(mine.body.plan.meals.length, 2);
  assert.deepEqual(mine.body.ticks, {});
  const [m1] = mine.body.plan.meals;

  const ticked = await h.call('POST', '/api/nutrition/tick', { date: today, mealId: m1.id, eaten: true }, as(A));
  assert.equal(ticked.status, 200);
  assert.deepEqual(ticked.body.ticks[today], [m1.id]);
  // Someone else cannot tick this plan's meals: they have no plan, so the id means nothing to them.
  assert.equal((await h.call('POST', '/api/nutrition/tick', { date: today, mealId: m1.id, eaten: true }, as(B))).body.code, 'no-plan');
  assert.equal((await h.call('POST', '/api/nutrition/tick', { id: A, userId: A, date: today, mealId: m1.id, eaten: true }, as(C))).body.code, 'no-plan');
  // A day in the future, a made-up meal, a wrong type.
  const tooFar = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
  assert.equal((await h.call('POST', '/api/nutrition/tick', { date: tooFar, mealId: m1.id, eaten: true }, as(A))).body.code, 'date');
  assert.equal((await h.call('POST', '/api/nutrition/tick', { date: today, mealId: 'nope', eaten: true }, as(A))).body.code, 'meal');
  assert.equal((await h.call('POST', '/api/nutrition/tick', { date: today, mealId: m1.id, eaten: 'yes' }, as(A))).body.code, 'eaten');
  assert.equal(plan.meals.length, 2);
});

test('the trainer sees the ticks and the adherence, but only once the trainee has seen who trains them', async t => {
  const h = await start(t);
  const a = (await give(h, T1, A)).body.plan;
  const w = (await give(h, T1, W)).body.plan;     // allowed while waiting, like a workout plan
  await h.call('POST', '/api/nutrition/tick', { date: today, mealId: a.meals[0].id, eaten: true }, as(A));
  await h.call('POST', '/api/nutrition/tick', { date: today, mealId: w.meals[0].id, eaten: true }, as(W));
  const seen = (await read(h, T1, A)).body;
  assert.equal(seen.waiting, false);
  assert.deepEqual(seen.ticks[today], [a.meals[0].id]);
  assert.equal(seen.adherence.eaten, 1);
  const hidden = (await read(h, T1, W)).body;
  assert.equal(hidden.waiting, true);
  assert.deepEqual(hidden.ticks, {});
  assert.equal(hidden.adherence, null);
  assert.ok(hidden.plan, 'the plan itself is the trainer\'s own work');
});

test('taking a plan back, and the trainee keeping their ticks and their plan when they leave', async t => {
  const h = await start(t);
  await give(h, T1, A);
  assert.equal((await h.call('POST', '/api/trainer/trainee/nutrition/remove', { id: A }, as(T2))).status, 404);
  assert.equal((await h.call('POST', '/api/trainer/trainee/nutrition/remove', { id: A }, as(T1))).status, 200);
  assert.equal((await h.call('POST', '/api/trainer/trainee/nutrition/remove', { id: A }, as(T1))).status, 404);
  assert.equal((await h.call('GET', '/api/nutrition', undefined, as(A))).body.plan, null);
  // A plan given, then the trainee leaves their trainer: the plan stays theirs, the trainer loses sight of it.
  await give(h, T1, A);
  assert.equal((await h.call('POST', '/api/trainer/leave', {}, as(A))).status, 200);
  assert.ok((await h.call('GET', '/api/nutrition', undefined, as(A))).body.plan);
  assert.equal((await read(h, T1, A)).status, 404);
});

test('deleting a profile deletes its plan and its ticks, and nothing of anyone else\'s', async t => {
  const h = await start(t);
  const a = (await give(h, T1, A)).body.plan;
  const b = (await give(h, T2, B)).body.plan;
  await h.call('POST', '/api/nutrition/tick', { date: today, mealId: a.meals[0].id, eaten: true }, as(A));
  await h.call('POST', '/api/nutrition/tick', { date: today, mealId: b.meals[0].id, eaten: true }, as(B));
  assert.equal((await h.call('POST', '/api/admin/user/delete', { id: A }, as(ADMIN))).status, 200);
  const db = JSON.parse(fs.readFileSync(path.join(h.dataDir, 'db.json'), 'utf8'));
  assert.equal(db.nutrition[A], undefined);
  assert.equal(db.nutritionLog[A], undefined);
  assert.ok(db.nutrition[B] && db.nutritionLog[B]);
});

test('setting and taking back a plan is in the activity log', async t => {
  const h = await start(t);
  await give(h, T1, A);
  await h.call('POST', '/api/trainer/trainee/nutrition/remove', { id: A }, as(T1));
  const log = await h.call('GET', '/api/admin/audit', undefined, as(ADMIN));
  const evs = (log.body.events || log.body.rows || []).map(e => e.ev);
  assert.ok(evs.includes('trainer.nutrition.set'));
  assert.ok(evs.includes('trainer.nutrition.remove'));
});
