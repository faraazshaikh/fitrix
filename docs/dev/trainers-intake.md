# Trainer intake and AI draft (Step 3)

Status: SPEC v3 (17 Nov 2026). Server side built on branch `feat/v1.6.0-intake` (`api/intake.js`, routes, tests, not pushed or released); screens, n8n workflow and model test still to do. Builds on [trainers.md](trainers.md) (Steps 1 and 2, released as v1.5.1).
Build the server side first, with the isolation tests, then the screens. Nothing goes to real clients until the
go-live gate at the end passes.

## What it is

A trainee who signs up under a trainer fills in a short intake on their first open. The trainer sees the answers,
asks for an AI draft, reviews and edits it, and sends it. The trainee sees nothing until it is sent, and sees
"your trainer is preparing your plan" meanwhile.

## Decisions taken

1. The AI never sends anything. A draft exists only on the trainer's side until the trainer sends it.
2. The intake is the first screen after sign-up, not a separate website.
3. English only for now (intake, drafts and the AI prompt).
4. Numbers (calories, protein) come from code, never from the AI. Code reuses `frontend/src/lib/body-calc.js`
   (Mifflin-St Jeor, or Katch-McArdle with a body fat figure; activity factors 1.2 to 1.9), so the numbers match what
   the trainee already sees in the app. Fittr's own method is not published; if the owner has its numbers, compare.
   Goal adjustment on top: lose fat about 300 to 500 kcal below maintenance, gain about 250 to 500 above.
   Intake days per week maps to the activity level; a physical job bumps it one level. Only used from Step 4.
5. The AI runs outside the app server: Fitrix sends a signed webhook to n8n on the VPS, n8n calls OpenRouter with ONE
   fixed model, and n8n posts the draft back through one narrow inbound route. A Google Sheet may be a log of
   IDs, timestamps and status only, never health answers. The sheet is not the pipeline or a source of truth.
6. Model: provisional pick DeepSeek V4.1 Flash via OpenRouter, fallback GLM 5.3 Flash. Sonnet 5.5 was dropped on cost
   and is only the reference in the model test. Not final until the model test passes.
7. Structured health answers (injury areas, allergies, diet) DO go to the AI, because a plan that ignores them is
   unsafe. Free text is trainer-only and never goes to the AI, with no opt-in.
8. Code checks every draft against the ticked injuries and allergies after the AI returns it, and a conflict blocks Send.

## The intake (shown one question per screen, in the look of `views/CoachIntake.jsx`)

About you
1. Date of birth (also the 18+ check; under 18 is refused)
2. Sex (optional; needed for the calorie maths in Step 4)
3. Height and weight (from the profile, confirmed on screen)

Goal and training
4. Goal: Get stronger, Build muscle, General fitness, Lose fat, Endurance
5. Target, optional: how much to gain or lose and by when
6. Days per week (1 to 6)
7. Session length: 30, 45, 60 or 90 minutes
8. Gym access: full gym, basic gym, home, none (sets the equipment list)
9. Experience: new, coming back after a break, training regularly

Lifestyle
10. Job activity: desk, on my feet, heavy physical work

Health (tick-boxes, these go to the AI)
11. Injury areas: knee, shoulder, lower back, neck, wrist, hip, other
12. Allergies and intolerances: gluten, dairy, nuts, eggs, shellfish, soy, other
13. Safety screen: has a doctor advised you against exercise, or do you have a heart condition, chest pain on
    exertion, diabetes, high blood pressure, are you pregnant, or on regular medication? Yes or no, with optional
    details for the trainer only. Any yes forces the review flag and a "see a doctor first" notice to the trainee.
    We never diagnose or give medical advice.

Food (stored for Step 4)
14. Diet: veg, eggs, non-veg, halal, Jain, other, and dislikes
15. Meals per day

Close
16. Anything else (free text, trainer only), then the consent ticks: my trainer can see my data, an AI provider
    receives my structured answers, I am 18 or over.

TO CONFIRM with the owner or the coach: exact wording of the coach's five goals and four gym options. Until then the
Coach's own wording is used. Progress is saved per screen so an abandoned intake can be resumed.
Plan length, price and referral from the coach's Google Form are sales admin, not intake; they map to the invite's
access months and stay out of this feature.

## Data model (db.json, no new files)

- `db.intake[uid] = { at, updatedAt, v, answers: {...}, notes: { safetyDetails, dislikes, anythingElse }, consent: { trainer, adult, ai, aiAt? } }`.
  Written only by the trainee for their own uid. `v` is a counter that goes up on each save, used to spot a stale draft.
  `answers` holds only the closed lists and numbers; everything typed is in `notes`, which only the trainer reads.
- `db.drafts[trainerId][traineeId] = { id, status: 'draft' | 'sent', createdAt, updatedAt, intakeV, bundle, openedByTrainer, job: { id, status: 'queued' | 'done' | 'failed', at, intakeV }, sentAt?, sentAids?, acks?, overrides? }`.
  Keyed by trainer first, so another trainer's drafts are unreachable by construction. `bundle` is the validated plan
  (name, week, routines, customEx). A new request keeps the old bundle on screen until the new one lands.
- `db.draftLog` is a list of `{ trainerId, traineeId, at }` kept for two days, only to count the daily limits.
- A draft is a SET of routines (one per training day). `assignPlan` takes one routine of up to 60 exercises, with a
  limit of 12 plans per trainee and 64 KB each (`api/assigned-plan.js`), so Send assigns each routine in turn, undoes
  the ones already given if any fails, and refuses up front if the 12-plan limit would be exceeded.
- `cleanPlan` only checks exercise ids are strings, not that they exist. Every draft, whether it comes from n8n or the
  trainer's edits, must pass the Coach validator (`api/coach/core/validate.js`: library ids, equipment) on the server
  before it is stored or sent.

## Access rule

Everything trainer-side goes through the existing `requireTrainee` guard (one 404 for "not a trainer", "no such id" and
"not yours"). Nothing is read from a trainer's body except the edited routines. `canSee` applies: a trainer sees the
intake and any draft only while the trainee's `trainerAck` names that trainer.

## Routes

Trainee:

| Route | Does |
| --- | --- |
| `GET /api/intake` | the caller's own answers |
| `POST /api/intake` | saves the caller's answers; requires the consent ticks; a changed intake marks open drafts stale |
| `POST /api/intake/withdraw-ai` | withdraws AI consent; stops future drafts and deletes every draft made from the answers |
| `POST /api/intake/delete` | deletes the answers and the drafts made from them |

Trainer, own trainees only (`requireTrainee`):

| Route | Does |
| --- | --- |
| `GET /api/trainer/trainee/intake?id=` | the answers including the trainer-only notes, and the flags. 409 `waiting` until the trainee has seen who their trainer is |
| `POST /api/trainer/trainee/draft/request` | `{ id }`. Needs an intake and the trainee's AI agreement. Queues one job, posts the signed request to n8n, returns at once. 409 while one is pending, 429 past the daily caps, 502 if n8n is unreachable |
| `GET /api/trainer/trainee/draft?id=` | the current draft, its flags, injury conflicts, whether it is stale and the job state. Reading it counts as opening it |
| `POST /api/trainer/trainee/draft/save` | `{ id, bundle }`. The trainer's edits, run through the same validator as an AI answer |
| `POST /api/trainer/trainee/draft/send` | `{ id, acks, overrides }`. Refused unless opened, not stale, every flag in `acks` and every injury conflict replaced or in `overrides` with a typed reason of 5 characters or more; assigns each routine as an assigned plan |
| `POST /api/trainer/trainee/draft/discard` | deletes the draft |

n8n only:

| Route | Does |
| --- | --- |
| `POST /api/automation/draft` | the one inbound route. Signed over the exact bytes received. It answers one job the server queued (`{ job, plan }` or `{ job, error }`): it cannot name a trainee, create a draft nobody asked for, read anything or send. The plan goes through the Coach's `validatePlan` with the equipment and days the intake allows; a refused plan answers 422 with the reasons and leaves the job open for a repair attempt |

Every route gets an `openapi.yaml` entry (the route test compares them) and each path under `/api/trainer/trainee/`
is covered by the existing sweep test.

## The n8n link

- Outbound webhook uses the existing signing in `api/integrations/crypto.js` (HMAC-SHA256 over `timestamp.body`,
  constant-time compare, clock window). The same scheme signs the inbound route.
- The payload is an allow-list built from structured answers only: goal, target, days, session length, gym access,
  experience, job activity, injury areas, allergy tags, diet, age band and sex. No name, email, free text, weight
  log, workouts, measurements, chats or photos.
- Inbound is bound to the job record the server created when the trainer asked, so it needs no trainee id and is
  idempotent: a second answer for a finished job changes nothing, and a job nobody answers in 5 minutes reads as
  failed. A draft over 64 KB is rejected.
- Configuration is two environment variables, `AUTOMATION_URL` (the n8n webhook) and `AUTOMATION_SECRET` (32
  characters or more). With either missing, AI drafts are off: the inbound route answers 404 and a request answers
  503 `ai-off`. The secret is separate from every other key, stored only on the server and in n8n, and rotates
  without touching anything else.
- The request carries `{ job, callback, payload }`; n8n posts the answer to `callback`.
- OpenRouter: a spend limit on the key itself, and only providers that do not train on the data (confirm the exact
  setting name in the OpenRouter account). DeepSeek's own first-party API retains data for training, so never call
  it directly.
- If n8n or the model is down: the intake still saves, the Draft button shows "unavailable", and the trainer builds the
  plan by hand as today. A job that never returns times out after 5 minutes and shows as failed.

## Flags and the code check

A draft carries flags the trainer must acknowledge one by one before Send. Flags: any yes on the safety screen, any
injury or allergy ticked, a very low BMI with a lose-fat goal, an aggressive target, age under 21 or over 60, coming
back after a break with a lose-fat goal on under 3 days, a draft the validator repaired, and a stale draft.
Blocking checks (not just flags): an exercise that loads a ticked injury area is flagged by a catalogue tag lookup and
blocks Send until the trainer replaces it or overrides with a typed reason (logged). In Step 4 the same applies to a
food carrying a ticked allergen tag, from a curated food list with allergen tags; free-typed foods are not allowed in
AI meal plans because they cannot be checked.
The calorie floor and gain/loss rate caps are enforced in code in Step 4, never by the prompt.

### Days a week, muscles twice a week, injuries out of the plan

- The split is chosen by the code from the days the person can train (`splitFor` in `api/intake.js`): 2 days full body
  twice, 3 days full body three times, 4 days upper and lower twice each, 5 days upper, lower, push, pull, legs, 6 days
  push, pull, legs twice. From 2 days up, each of chest, back, shoulders and legs is in two sessions. The split goes to
  the AI in the payload; the AI only fills each session with exercises.
- After the draft arrives, `frequencyGaps` counts the sessions that train each of those four groups. A group under two
  sessions shows in the trainer's view (`frequency`) and needs the code `frequency` in `acks` before Send. One training
  day is never held to it.
- Ticked injuries go to the AI as an `avoid` word list. When the draft arrives, `stripConflicts` takes out every
  exercise that loads a ticked area and keeps the list (`removed`) for the trainer. The Send check still runs against
  the full rules, so an exercise the trainer puts back needs a typed reason.

## Trainee screens

- First open under a trainer: consent line (shown at sign-up), then the intake, then "Your trainer is preparing your
  plan". If nothing arrives in 48 hours the trainee sees "still being prepared", the trainer gets a push, and the
  admin sees a stale-intake flag.
- When the plan is sent, the existing pull-to-refresh and assigned-plan path delivers it.
- A trainee can edit their intake later in You. A change after sending only marks the intake as updated for the
  trainer; it never changes an assigned plan.
- Wording makes clear this is a coach's plan, not medical advice.

## Privacy and deletion

- Health answers are special-category data in the UK and covered by India's DPDP Act. Explicit consent, a stated
  purpose, and deletion on request. This is a product decision, not legal advice: have a qualified person check the
  consent wording and the calorie safety limits (BMI and body-fat cut-offs differ for South Asians) before real
  clients use it.
- `removeAccount()` removes the intake, any drafts for them and the drafts they held as a trainer; a trainee leaving, a release or a move deletes the drafts under that link and leaves the trainee's own intake, and a demoted trainer's drafts go. The n8n job state lives in the draft and goes
  with it. Withdrawing AI consent deletes every draft made from the answers.
- Backups hold these answers, so they get a retention period (30 days proposed) and encryption off the server.
- The Google Sheet log holds IDs, timestamps and status only.

## Activity log

As built: `intake.save`, `intake.ai.withdraw`, `intake.delete`, `trainer.intake.view`, `trainer.draft.request`,
`trainer.draft.ready` (the answer arrived), `trainer.draft.edit`, `trainer.draft.send` (with the number of overrides)
and `trainer.draft.discard`. Labels are in `frontend/src/lib/audit.js`. The acknowledged flags and the typed override
reasons are kept on the sent draft. A refused inbound signature is counted against the caller's address and slows it
down; it is not written to the log, so junk requests cannot fill it.

## Tests (the release is blocked on these)

Pure (`api/test/intake.test.js`):

1. Intake validation: allowed values per question, text length limits, no extra keys kept, date of birth under 18 refused.
2. The n8n payload builder holds only allow-listed keys (snapshot of the key list) and never contains free text.
3. `intakeFlags` per rule above.
4. The injury and allergy conflict check.

Real server (`api/test/server-intake.test.js`, same cast as the trainer tests: Admin, T1, T2, A, B, C):

5. T1 gets 404 on B's intake, draft, save, open, send and discard, identical to a missing id; B's data is unchanged.
6. The sweep test passes with the new `/api/trainer/trainee/...` paths.
7. A trainee cannot read or write another trainee's intake.
8. A `waiting` trainee's intake is closed to the new trainer until the ack.
9. Move A from T1 to T2: T1 loses the draft at once (drafts are the trainer's working papers and are deleted with the link); the trainee keeps their own intake, which T2 reads once A has seen who their trainer is. Moved back, T1 starts with no draft.
10. Trainer demoted or disabled: draft routes are 404 with the session already held.
11. Draft is refused when A has no AI consent; the intake still saves. Withdrawing consent deletes the open draft.
12. Send is refused until the draft is opened, not stale, and every flag acknowledged.
13. The health free text is absent from the n8n payload by default and present only when `includeFreeText` is set.
14. Rate limits: 3 drafts per trainee per day and 25 per trainer per day.
15. A prompt-injection string typed into free text never appears in the payload.
16. A draft with an exercise that conflicts with a ticked injury cannot be sent without an override.
17. An unsigned, replayed or out-of-window webhook is rejected; the n8n key cannot read anything or send a plan.
18. A draft with an unknown exercise id or off-equipment exercise is rejected by the validator.
19. Deleting an account removes its intake and drafts; leaving or release makes them unreachable.
20. Two simultaneous draft requests give one draft; a retry of the same `(trainee, intakeV)` gives the same draft.
21. A stale draft (intake changed after it) cannot be sent until refreshed.
22. Send of a plan set that would exceed 12 plans is refused as a whole, not half-assigned.

As built, the pure file has 16 tests and the server file 14 (`api/test/server-intake.test.js`, numbered 5 to 17 inside
the file). They cover 1 to 9, 11, 12, 14 to 19 and 21 above. Not yet covered by a test of its own: 10 (a disabled
trainer's held session; demotion is covered), 20 (two simultaneous requests; the one-job-at-a-time rule is covered in
sequence and Node handles requests one at a time) and 22 (the 12-plan limit on Send; the limit and the rollback are in
the code). Test 13 became "free text never leaves", since free text has no opt-in.

Break each new rule on purpose once, as in Steps 1 and 2, and check a test fails each time. Done once for 21 rules:
the flag, injury, stale and opened checks on Send, free text in the payload, under 18, both quotas, one job at a
time, a job answered once, the inbound signature, AI consent, validation of inbound plans and of the trainer's edits,
trainee consent withdrawal, the trainer-needed check on saving, the waiting check on reading, and deletion on account
removal, release, leaving, a move and a demotion. Every one made at least one test fail.
Frontend: intake flow, preparing screen, trainer Draft button states (no Coach, no consent, running, ready, failed,
stale), the flags panel, Send disabled until every flag is acknowledged.

## Ways to break it that were considered

| Slip | Why it fails |
| --- | --- |
| Trainer reads another trainer's draft by id | drafts are keyed by trainer; guard answers 404 |
| Under-18 signs up with a false date of birth | cannot be verified; wording puts responsibility on the user; under-18 date refused |
| Free text reaches the AI | allow-listed payload, tests 2, 13, 15 |
| Prompt injection in free text | free text never in the prompt; output must pass the validator |
| AI invents an exercise or uses off-equipment ones | server validator, test 18 |
| AI ignores an injury or allergy | code check blocks Send, tests 4, 16 |
| Stolen n8n key | can only create drafts, signed with a timestamp, rotates, tests 17 |
| Replay of a webhook | timestamp window and idempotency, tests 17, 20 |
| Trainer clicks Send without reading | every flag needs its own tick, logged, test 12 |
| Intake edited after the draft | draft marked stale, test 21 |
| Trainee moved or released | `canSee` plus key by trainer, tests 8, 9, 19 |
| Cost runaway | daily caps and a spend limit on the OpenRouter key |
| Health data leaks via the sheet log or backups | log holds no health data; backups encrypted with retention |
| Trainer never responds | 48 hour stale flag, push, admin flag |

## Operations

- Intake and drafts live in `db.json`, so existing backups cover them: `/var/backups/fitrix`, the Hostinger snapshot
  and weekly backups, and `db.json.bak`. Gaps to close before go-live: automate the off-server copy (it is manual
  today), encrypt and set retention, export the n8n workflow into the repo after each change, add an uptime check on
  the health URL, an n8n failure workflow that messages the owner on Telegram, and one restore test to a scratch folder.
- Running cost: about 0.2 to 0.5p per workout draft on the cheap models, under 2p per client with regenerations, and
  about £2 to £5 a month for 100 new clients. No new fixed costs.

## Model test (before the model is fixed)

Run 10 sample intakes (beginner, injured knee, home gym, weight gain, lose fat, coming back after a break, desk job,
heavy job, low days per week, an allergy case) through DeepSeek V4.1 Flash, GLM 5.3 Flash and Sonnet 5.5 as the
reference. Score each draft: valid format, right number of days, only the equipment they have, injuries respected,
passes the validator on the first try. Fix the cheapest model that passes. Cost is about 20p in total.

## Go-live gate (nobody outside the test accounts until all five pass)

1. The model test passes.
2. All tests above pass, including the break-each-rule-once check.
3. A backup restore test passes.
4. A dry run with the coach using fake clients.
5. Two or three friendly real users, with the owner watching.

## Open questions

1. Exact wording of the coach's goal and gym options (above).
2. Reuse the Coach's AI consent for the intake, or a separate one? Default: separate, shown on the intake's first
   screen, because the provider is different (OpenRouter).
3. Limits: 3 per trainee and 25 per trainer a day. Default: yes.
4. Free text in the AI prompt: decided in the build as never. The trainer reads it; it is not an option on the request.
5. Backup retention period (30 days proposed) and who holds the encryption key.

## Build order

1. `api/intake.js` (validation, flags, payload, conflict check) with unit tests. Done.
2. Routes, guard use, validator on every draft, signed inbound route, deletion hooks, openapi, server tests. Done, with
   the break-each-rule-once check (21 rules disabled one at a time, each caught).
3. n8n workflow and the model test.
4. Intake screens, preparing screen, trainer Draft and review screens, frontend tests.
5. Docs, CHANGELOG, version bump (v1.6.0), then the go-live gate.

Model plan: steps 1 and 2 are the access-control work. Fable is unavailable, so Sonnet 5.5 on high effort, with the
break-each-rule-once check, and Opus 5.5 as a one-off review of the finished diff if the usage limits allow. Steps
3 to 5 on Sonnet 5.5 medium.
