# Food diary, water and habits, the week, partners (v1.7.0)

Built 9 Dec 2026 for two people (Faraaz and his wife), ready for a few coaching clients later.
English only, like the other Fitrix additions. The Project copy of this note is
`claude/v1.7.0-food-week-partner-spec.md`.

## Principles

- Logging is quick: recent foods first, Indian household portions, one tap for water and habits.
- No guilt: going over a target looks the same as staying under it. There are no streaks; habits
  are a weekly %.
- The server works out the numbers from the food and the grams (`api/food-core.js`, shared with
  the phone so the preview matches). Only Quick add takes a typed number, on purpose.
- Everything stays on the person's own server.

## Where things live

| What | Where | Code |
|---|---|---|
| Diary: targets, habits, days (food, water ml, habits done), check-ins | `DATA_DIR/diary/<uid>.json` | `api/diary.js` |
| Our foods and recipes (owner + partner see them) | `DATA_DIR/diary/household.json` | `api/household.js` |
| The INDB food list | `DATA_DIR/foods/indb.json` | `api/foods.js`, `api/xlsx-lite.js` |
| Everyday basics (USDA) | in the repository | `api/basic-foods.js`, made by `scripts/build-basic-foods.mjs` |
| Partner links, codes, weight sharing | `db.json` (`partners`, `partnerCodes`, `partnerShare`) | `api/partner.js` |
| The week summary (phone and server) | | `api/week-core.js` |
| Meal plan statuses (swapped, skipped) | `db.json` (`nutritionStatus`) | `api/nutrition.js` |

A deleted profile takes its diary file, its foods and recipes and its partner link with it
(`removeAccount` in `api/server.js`). The nightly backup already covers the whole data folder.

## The food list (licence)

The Indian Nutrient Databank (Vijayakumar et al., 2024; github.com/lindsayjaacks/Indian-Nutrient-Databank-INDB-)
has 1,014 Indian dishes with their usual serving, plus small USDA and UK gap-filler tables. Its
repository has no licence file, so the data is **never committed here or built into an image**.
An admin presses "Add the food list" on the Food screen; the server downloads the three
spreadsheets and converts them (`importIndb`) for private use on that server. The app credits the
source wherever the foods show. Before coaching clients use it, ask the INDB authors. IFCT 2017 is
not used (NIN requires written permission). Open Food Facts (ODbL) would be the barcode source later.

The INDB is mostly cooked dishes. About 200 everyday basics (fruit, nuts, milk, plain meat and fish, bread,
vegetables) come from the USDA's FoodData Central, SR Legacy, which is in the public domain (CC0), so they
are in the repository. `scripts/build-basic-foods.mjs` picks and names them; every number is the USDA's. They
join the list once it is imported. Plain paneer is in neither: it comes from the UK's CoFID 2021 (Open Government
Licence v3.0, so it may be committed, and the credit line names it). It has no jaggery and no chicken biryani: those are for "our foods".
Two INDB entries that count far too little (a boiled egg weighed with its water, a banana weighed with its
skin) cannot be found any more; what was logged with them still opens.

## Portions

A food's own serving first (a chapati 36 g, a bowl of dal makhani 353 g, a tea cup), then grams,
katori 150 g, tsp 5 g, tbsp 15 g and cup 240 g. Grams are typed as grams (up to 5,000), the rest as a
count (up to 100, halves allowed).

## Targets

Own targets first, else the trainer's nutrition plan, else none (water defaults to 2,500 ml).
"Work it out for me" uses `targetsFor` from `api/nutrition.js`, with the same floors (1,200 kcal
women, 1,500 men, when cutting) and the 1% a week loss cap.

## Partner

One partner each, linked by an 8-letter code that works once for 24 hours. Each sees the other's
week (workouts, days of food logged, average water, habits %) and their foods and recipes. Weight is
shown only if its owner switches "Share my weight trend" on. Photos, measurements and the food
entries themselves are never shared. Either side can unlink at once.

## Indian BMI and waist bands

The body calculators show BMI with Asian Indian bands (healthy 18.5 to 22.9, overweight 23 to 24.9,
obese 25 and over), waist-to-height (aim under 0.5) and the waist cut-off (90 cm men, 80 cm women).
Information, not a diagnosis (`lib/body-calc.js`).

## Not yet

Barcode scanning (Open Food Facts), typed or photo meal logging through the AI coach with a confirm
step, meal and water reminders, and a Food card on Home.

## One Coach (`/coach`, `views/CoachTalk.jsx`)
One chat in front of the parts that already existed. `POST /api/coach/talk` only sorts a message into wants
(`api/coach-talk.js` `KINDS`); the app then calls the part that does each one:
- `ate`: `POST /api/coach/meal`, as before. `/coach/meal` (from Add food) skips the sorting.
- `diet`: `POST /api/coach/diet` gives rows, numbers and `steps`, and saves nothing. `POST /api/coach/diet/apply`
  carries the steps out, reading every food from the list again by its id. `at` (the diet's `updatedAt`) must still
  match. `POST /api/coach/diet/undo` puts back the copy kept as `dietBefore`, until the diet is changed again.
- `plan`, `workout`, `question`: the plan Coach's jobs (`api/coach/`), with its cards from `views/CoachChat.jsx`.
  Its own screen, with the kept thread, history and automatic reviews, is `/coach/workouts`.
- `target`, `checkin`: a button to the weekly check-in. Only the check-in moves the calorie target.

The model names foods and amounts. Code decides the rest: `sameCalories` sizes a swap with no amount given, "make it
fit" is `dietAdvice`'s own sums, and `guard` refuses to go under `FLOOR_KCAL` or to cut while cuts are held. One yes
(`talkConsent`, `TALK_VERSION`) covers the chat and its meals; the workout part keeps its own as well
(`S.coach.consent`), and is asked for again if only that one was taken back. What was typed about an injury in the
setup is never sent (`lib/coach-setup.js`).
