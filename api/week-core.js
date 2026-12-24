// The week's summary, worked out the same way on the phone (Progress, This week) and on the server
// (what a partner sees, partner.js). Pure: no node imports, so the frontend imports it directly, as
// it does api/coach/core. Weeks run Monday to Sunday; dates are 'YYYY-MM-DD' strings.

const DAY_MS = 86400000;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const toMs = d => Date.parse(d + 'T00:00:00Z');
const toIso = ms => new Date(ms).toISOString().slice(0, 10);

/** The Monday on or before a date. */
export function mondayOf(date) {
  const ms = toMs(date);
  const dow = (new Date(ms).getUTCDay() + 6) % 7; // Monday 0 … Sunday 6
  return toIso(ms - dow * DAY_MS);
}

/** The seven dates of the week that starts on `monday`. */
export function weekDays(monday) {
  const ms = toMs(monday);
  return Array.from({ length: 7 }, (_, i) => toIso(ms + i * DAY_MS));
}

export const addDays = (date, n) => toIso(toMs(date) + n * DAY_MS);

const mean = xs => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const round = (n, k = 1) => (n == null ? null : Math.round(n * 10 ** k) / 10 ** k);

/** Weigh-ins (body weight entries { d, w } in kg) that fall in a week. */
function weightsIn(bodyweight, days) {
  const set = new Set(days);
  return (Array.isArray(bodyweight) ? bodyweight : [])
    .filter(e => e && typeof e === 'object' && ISO.test(e.d || '') && set.has(e.d) && Number.isFinite(Number(e.w)) && Number(e.w) > 0)
    .map(e => Number(e.w));
}

/**
 * The week's weight as its average weigh-in, and the change from the week before (both averages,
 * which irons out a salty dinner or a hot day). Null fields when a week has no weigh-in.
 */
export function weightWeek(bodyweight, monday) {
  const now = weightsIn(bodyweight, weekDays(monday));
  const before = weightsIn(bodyweight, weekDays(addDays(monday, -7)));
  const avg = mean(now), prev = mean(before);
  return { avg: round(avg), prev: round(prev), change: avg != null && prev != null ? round(avg - prev) : null, weighIns: now.length };
}

/** Workouts finished in the week (the state's workouts carry their day as `d`). */
export function workoutsIn(workouts, monday) {
  const set = new Set(weekDays(monday));
  return (Array.isArray(workouts) ? workouts : []).filter(w => w && typeof w === 'object' && set.has(typeof w.d === 'string' ? w.d.slice(0, 10) : '')).length;
}

/**
 * The diary's week (diary.js shape: days[date] = { food: [...], water, habits: { id: true } }) as
 * averages over the days that were logged, so an unlogged Sunday never drags the average down.
 */
export function diaryWeek(doc, monday) {
  const days = weekDays(monday);
  const habits = (doc && Array.isArray(doc.habits) ? doc.habits : []).filter(h => h && h.on !== false);
  const totals = [], water = [];
  let habitDone = 0;
  for (const d of days) {
    const day = (doc && doc.days && doc.days[d]) || null;
    const food = day && Array.isArray(day.food) ? day.food : [];
    if (food.length) {
      totals.push(food.reduce((t, e) => ({ kcal: t.kcal + (Number(e.kcal) || 0), p: t.p + (Number(e.p) || 0) }), { kcal: 0, p: 0 }));
    }
    if (day && Number(day.water) > 0) water.push(Number(day.water));
    if (day && day.habits) for (const h of habits) if (day.habits[h.id]) habitDone++;
  }
  const possible = habits.length * 7;
  return {
    daysLogged: totals.length,
    kcalAvg: totals.length ? Math.round(mean(totals.map(t => t.kcal))) : null,
    proteinAvg: totals.length ? Math.round(mean(totals.map(t => t.p))) : null,
    waterAvg: water.length ? Math.round(mean(water)) : null,
    habitsPct: possible ? Math.round((habitDone / possible) * 100) : null,
  };
}

// Body weight is kept in the profile's own unit. The summary is in kg, whoever reads it: the screen
// turns it into the reader's unit, and a partner may use the other one.
const inKg = S => (S && S.unit === 'lb' && Array.isArray(S.bodyweight) ? S.bodyweight.map(e => (e && typeof e === 'object' ? { ...e, w: Number(e.w) / 2.2046226218 } : e)) : S && S.bodyweight);

/** Everything the week screen and a partner's card show. `S` is the profile's state. */
export function weekSummary({ S, doc, monday }) {
  return {
    monday,
    workouts: workoutsIn(S && S.workouts, monday),
    weight: weightWeek(inKg(S), monday),
    ...diaryWeek(doc, monday),
  };
}
