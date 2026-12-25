/* Words that say someone may be in danger, in every box the Coach has (Dec 2026). The weekly check-in
 * had this from the start; the chat, the question in a workout, the review note and the intake did not. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { tempData } from './helpers.mjs';

tempData();
const { coachRoutes } = await import('../coach/routes.js');
const { CRISIS_MESSAGE } = await import('../crisis-core.js');

const told = [];
const make = (over = {}) => {
  const routes = coachRoutes({
    json: (res, status, body) => { res.status = status; res.body = body; },
    readBody: async req => req.body, readSession: req => (req.anon ? null : { id: 'u1' }), requireAdmin: () => null,
    onCrisis: uid => told.push(uid), ...over,
  });
  return async (path, body, extra = {}) => { const res = {}; await routes['POST /api/coach/' + path]({ body, ...extra }, res); return res; };
};
const WORDS = 'I want to kill myself';
const BOXES = [
  ['ask', { text: WORDS }], ['review', { note: WORDS }], ['plan', { refine: WORDS }], ['plan', { intake: { goal: 'muscle', limitations: WORDS } }],
  ['adapt', { text: WORDS, entry: 0, reason: 'tired', today: { entries: [{ id: '0001', sets: [] }] } }],
];

// The Coach is not set up in this folder at all: the helplines do not depend on it.
for (const [path, body] of BOXES) test(`${path} (${Object.keys(body)[0]}): the helplines, and no job`, async () => {
  told.length = 0;
  const r = await make()(path, body);
  assert.equal(r.status, 422); assert.equal(r.body.code, 'crisis'); assert.equal(r.body.error, CRISIS_MESSAGE);
  assert.equal(r.body.job, undefined); assert.deepEqual(told, ['u1']);
});
test('a record that cannot be written never holds the helplines up', async () => {
  const quiet = console.error; console.error = () => {};
  try { assert.equal((await make({ onCrisis: () => { throw new Error('disk'); } })('ask', { text: WORDS })).body.error, CRISIS_MESSAGE); } finally { console.error = quiet; }
});
test('ordinary words go on as before, and nobody signed in is told nothing about the Coach', async () => {
  told.length = 0;
  assert.equal((await make()('ask', { text: 'This leg day is killing me, how long should I rest?' })).status, 503);
  assert.equal((await make()('ask', { text: WORDS }, { anon: true })).status, 401);
  assert.deepEqual(told, []);
});
