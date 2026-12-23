// The coach's facts and rules (v1.9.0): what the week actually says, worked out in code, and
// which changes are safe to suggest. The AI coach (the Sunday check-in) reads this and explains
// it; it never invents a number and can only pick from `moves`. Pure, no I/O: the server hands
// in the profile's state, diary and targets (GET /api/coach/brain), the tests hand in fixtures.
//
//   - Trend weight: a smoothed line through the weigh-ins (each day's weigh-in moves it 10% of the
//     way, as in The Hacker's Diet), so water swings of a kilo do not read as fat gained or lost.
//   - Real expenditure: what was eaten minus what the trend says was stored or lost, over the last
//     three weeks (about 7,700 kcal a kilo). Only with enough logged days and weigh-ins, with a
//     confidence that says how far to trust it. It replaces the formula's guess as it firms up.
//   - Waist against two and four weeks ago, adherence of the last seven days, sleep and resting
//     heart rate against the person's own baseline (the weekly Health Connect averages), and
//     workouts a week.
//   - A situation for the goal, and the calorie moves allowed for it, inside the same floors as
//     api/nutrition.js (1,200 kcal women, 1,500 men, on a deficit).
import { addDays, mondayOf, workoutsIn } from './week-core.js';

export const GOALS = ['lose', 'recomp', 'gain', 'maintain'];
export const KCAL_PER_KG = 7700;
const KCAL_PER_KG_DAY = KCAL_PER_KG / 7;
const TREND_ALPHA = 0.1;
const WINDOW_DAYS = 21;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const round = (n, k = 1) => (n == null || !Number.isFinite(n) ? null : Math.round(n * 10 ** k) / 10 ** k);
const mean = xs => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** { day: kg } of the weigh-ins (a day's several weigh-ins averaged), valid ones only. Body weight
 *  is stored in the profile's unit (a kg/lb switch converts it, frontend lib/units.js), so an lb
 *  profile's readings are turned into kg here, before any maths. */
function weighIns(bodyweight, unit = 'kg') {
  const by = {};
  const k = unit === 'lb' ? 1 / 2.2046226218 : 1;
  for (const e of Array.isArray(bodyweight) ? bodyweight : []) {
    const w = Number(e && e.w) * k;
    if (!e || !ISO.test(e.d || '') || !(w > 20 && w < 400)) continue;
    (by[e.d] = by[e.d] || []).push(w);
  }
  const out = {};
  for (const [d, ws] of Object.entries(by)) out[d] = mean(ws);
  return out;
}

/** The trend on every day from the first weigh-in to `today`: { day: kg }. */
export function trendSeries(bodyweight, today, unit = 'kg') {
  const w = weighIns(bodyweight, unit);
  const days = Object.keys(w).filter(d => d <= today).sort();
  if (!days.length) return {};
  const out = {};
  let t = w[days[0]];
  for (let d = days[0]; d <= today; d = addDays(d, 1)) {
    if (w[d] != null) t += TREND_ALPHA * (w[d] - t);
    out[d] = t;
  }
  return out;
}

/** The day's calories and protein when it has food logged, else null. */
function dayFood(doc, d) {
  const food = doc && doc.days && doc.days[d] && Array.isArray(doc.days[d].food) ? doc.days[d].food : [];
  if (!food.length) return null;
  return food.reduce((t, e) => ({ kcal: t.kcal + (Number(e.kcal) || 0), p: t.p + (Number(e.p) || 0) }), { kcal: 0, p: 0 });
}

/** The waist (cm) nearest `day` within [from, to] days before `today`, or null. */
function waistNear(measurements, today, fromBack, toBack) {
  const lo = addDays(today, -toBack), hi = addDays(today, -fromBack);
  const rows = (Array.isArray(measurements) ? measurements : [])
    .filter(m => m && ISO.test(m.d || '') && m.d >= lo && m.d <= hi && Number(m.waist) > 30 && Number(m.waist) < 300)
    .sort((a, b) => (a.d < b.d ? 1 : -1));
  return rows.length ? { d: rows[0].d, cm: Number(rows[0].waist) } : null;
}

/**
 * Everything the coach needs, from the profile's state (`S`: bodyweight, measurements, workouts,
 * sex), its diary (`doc`: days, health), its `targets` ({ kcal, p } or none), its `goal` and
 * `today` ('YYYY-MM-DD', the person's day). The last complete day is yesterday.
 */
export function brainFacts({ S = {}, doc = {}, targets = null, targetsFrom = 'own', goal = null, today }) {
  const yday = addDays(today, -1);
  const sex = S.sex === 'female' || S.sex === 'male' ? S.sex : null;

  // Weight
  const trend = trendSeries(S.bodyweight, yday, S.unit);
  const w = weighIns(S.bodyweight, S.unit);
  const weighIns14 = Object.keys(w).filter(d => d > addDays(yday, -14) && d <= yday).length;
  const tNow = trend[yday] ?? null, t14 = trend[addDays(yday, -14)] ?? null, t28 = trend[addDays(yday, -28)] ?? null;
  const ratePerWeek = tNow != null && t14 != null ? (tNow - t14) / 2 : null;
  const weight = {
    trend: round(tNow), weighIns14, lastOn: Object.keys(w).filter(d => d <= today).sort().pop() || null,
    ratePerWeek: round(ratePerWeek, 2),
    ratePct: tNow && ratePerWeek != null ? round((ratePerWeek / tNow) * 100, 2) : null,
    change28: tNow != null && t28 != null ? round(tNow - t28) : null,
  };

  // Real expenditure over the last three weeks
  const from = addDays(yday, -(WINDOW_DAYS - 1));
  const eaten = [];
  for (let d = from; d <= yday; d = addDays(d, 1)) { const f = dayFood(doc, d); if (f) eaten.push(f.kcal); }
  const tStart = trend[addDays(from, -1)] ?? null;
  const wIn = Object.keys(w).filter(d => d >= from && d <= yday).length;
  let expenditure = null;
  if (eaten.length >= 10 && wIn >= 4 && tStart != null && tNow != null) {
    const kcal = mean(eaten) - ((tNow - tStart) * KCAL_PER_KG) / WINDOW_DAYS;
    const confidence = eaten.length >= 18 && wIn >= 10 ? 'high' : eaten.length >= 14 && wIn >= 6 ? 'medium' : 'low';
    if (kcal > 800 && kcal < 6000) expenditure = { kcal: Math.round(kcal / 10) * 10, confidence, daysLogged: eaten.length, weighIns: wIn, days: WINDOW_DAYS };
  }

  // Waist
  const wNow = waistNear(S.measurements, today, 0, 10);
  const w14 = wNow && waistNear(S.measurements, wNow.d, 10, 21);
  const w28 = wNow && waistNear(S.measurements, wNow.d, 21, 42);
  const waist = {
    cm: wNow ? round(wNow.cm) : null, on: wNow ? wNow.d : null,
    change14: wNow && w14 ? round(wNow.cm - w14.cm) : null,
    change28: wNow && w28 ? round(wNow.cm - w28.cm) : null,
  };

  // The last seven complete days
  const week = [];
  for (let d = addDays(yday, -6); d <= yday; d = addDays(d, 1)) { const f = dayFood(doc, d); if (f) week.push(f); }
  const kcalAvg = week.length ? mean(week.map(f => f.kcal)) : null;
  const pAvg = week.length ? mean(week.map(f => f.p)) : null;
  const tk = Number(targets && targets.kcal) || null, tp = Number(targets && targets.p) || null;
  const adherence = {
    daysLogged: week.length,
    kcalAvg: kcalAvg == null ? null : Math.round(kcalAvg),
    kcalVsTargetPct: kcalAvg != null && tk ? round(((kcalAvg - tk) / tk) * 100) : null,
    proteinAvg: pAvg == null ? null : Math.round(pAvg),
    proteinPerKg: pAvg != null && tNow ? round(pAvg / tNow, 2) : null,
    proteinTarget: tp,
  };

  // Recovery: the latest kept health week against the up-to-four before it
  const hw = doc && doc.health && typeof doc.health === 'object' ? doc.health : {};
  const mondays = Object.keys(hw).filter(m => m <= mondayOf(yday)).sort().reverse();
  const last = mondays.length ? hw[mondays[0]] : null;
  const base = mondays.slice(1, 5).map(m => hw[m]).filter(Boolean);
  const baseRhr = mean(base.map(b => b.rhr).filter(v => v > 0));
  const recovery = {
    week: mondays[0] || null,
    sleep: last && last.sleep ? last.sleep : null,
    rhr: last && last.rhr ? last.rhr : null,
    rhrBaseline: base.filter(b => b.rhr > 0).length >= 2 ? round(baseRhr, 0) : null,
    steps: last && last.steps ? last.steps : null,
  };
  recovery.sleepLow = recovery.sleep != null && recovery.sleep < 360;
  recovery.rhrUp = recovery.rhr != null && recovery.rhrBaseline != null && recovery.rhr - recovery.rhrBaseline >= 4;

  // Training: workouts in each of the last four weeks, this week first
  const training = { perWeek: [0, 1, 2, 3].map(i => workoutsIn(S.workouts, mondayOf(addDays(yday, -7 * i)))) };

  // The coach's own record (api/coach-checkin.js): when a calorie change was last applied, and
  // until when cuts are off after an eating red flag.
  const log = doc && doc.coach && typeof doc.coach === 'object' ? doc.coach : {};
  const lastMoveOn = typeof log.lastMoveOn === 'string' && ISO.test(log.lastMoveOn) ? log.lastMoveOn : null;
  // No change at all until this day: a medical flag, or a crisis, whichever conversation it was in.
  const holdUntil = typeof log.holdUntil === 'string' && ISO.test(log.holdUntil) ? log.holdUntil : null;
  const noCutUntil = typeof log.noCutUntil === 'string' && ISO.test(log.noCutUntil) ? log.noCutUntil : null;
  const facts = {
    today, goal: GOALS.includes(goal) ? goal : null, sex, weight, expenditure, waist, adherence, recovery, training,
    targets: tk ? { kcal: tk, p: tp } : null, targetsFrom: targetsFrom === 'plan' ? 'plan' : 'own',
    lastMoveOn, noCutUntil, holdUntil,
  };
  return { ...facts, ...situation(facts) };
}

// Which way the week lets the target move, whatever the real burn works out to: the burn sets the
// size of a change, never its direction. Losing too fast is never answered with a cut, nor gaining
// too fast with more food, and "on track" is left alone.
const DIRECTION = {
  'on-track': [0, 0], 'losing-too-fast': [0, 150], 'drifting-down': [0, 150], recover: [0, 150],
  'gaining-fat': [-150, 0], 'gaining-too-fast': [-150, 0], 'drifting-up': [-150, 0],
};
const directionOf = (s, goal) => DIRECTION[s] || (s === 'stalled' ? (goal === 'gain' ? [0, 150] : [-150, 0]) : [-150, 150]);

// The floors and caps api/nutrition.js keeps for a deficit.
const floorFor = sex => (sex === 'female' ? 1200 : 1500);

/**
 * What the week means for the goal, and the calorie changes allowed: { situation, reasons, moves,
 * protein }. `moves` are kcal deltas on the current target, already inside the floors; the AI picks
 * one and explains it, and nothing changes until the person taps Apply.
 */
export function situation(f) {
  const reasons = [];
  const rate = f.weight.ratePct, w14 = f.waist.change14, w28 = f.waist.change28;
  let s, deltas;
  if (!f.goal) { s = 'need-goal'; deltas = [0]; reasons.push('No goal set yet.'); }
  else if (f.weight.weighIns14 < 4 || rate == null) { s = 'need-weigh-ins'; deltas = [0]; reasons.push('Fewer than 4 weigh-ins in two weeks, or under two weeks of them: the trend is not reliable yet.'); }
  else if (f.adherence.daysLogged < 4) { s = 'need-logging'; deltas = [0]; reasons.push('Food logged on fewer than 4 of the last 7 days: changing calories would be guessing.'); }
  else if (f.recovery.sleepLow || f.recovery.rhrUp) {
    s = 'recover'; deltas = [0, 100];
    if (f.recovery.sleepLow) reasons.push('Sleep averaged under 6 hours.');
    if (f.recovery.rhrUp) reasons.push('Resting heart rate is 4+ bpm above your usual.');
  } else if (f.goal === 'recomp') {
    if (rate < -0.5) { s = 'losing-too-fast'; deltas = [100, 150]; reasons.push('Weight is falling faster than recomposition wants (over 0.5% a week).'); }
    else if (rate > 0.35 && w14 != null && w14 >= 0.5) { s = 'gaining-fat'; deltas = [-100, -150]; reasons.push('Weight and waist are both going up.'); }
    else if (Math.abs(rate) <= 0.35 && w14 != null && w14 <= -0.5) { s = 'on-track'; deltas = [0]; reasons.push('Waist is down while weight holds: recomposition is working.'); }
    else if (Math.abs(rate) <= 0.35 && w28 != null && Math.abs(w28) < 0.5 && (f.adherence.kcalVsTargetPct == null || Math.abs(f.adherence.kcalVsTargetPct) <= 10)) {
      s = 'stalled'; deltas = [0, -100]; reasons.push('Weight and waist have barely moved in four weeks with good adherence.');
    } else { s = 'keep-going'; deltas = [0]; if (w14 == null) reasons.push('No waist reading to compare yet: measure it this Sunday.'); }
  } else if (f.goal === 'lose') {
    if (rate < -1) { s = 'losing-too-fast'; deltas = [100, 150]; reasons.push('Losing over 1% a week.'); }
    else if (rate > -0.25) { s = 'stalled'; deltas = [0, -100, -150]; reasons.push('Losing under 0.25% a week.'); }
    else { s = 'on-track'; deltas = [0]; }
  } else if (f.goal === 'gain') {
    if (rate > 0.5) { s = 'gaining-too-fast'; deltas = [-100, -150]; reasons.push('Gaining over 0.5% a week.'); }
    else if (rate < 0.1) { s = 'stalled'; deltas = [0, 100, 150]; reasons.push('Gaining under 0.1% a week.'); }
    else { s = 'on-track'; deltas = [0]; }
  } else {
    if (Math.abs(rate) <= 0.25) { s = 'on-track'; deltas = [0]; }
    else { s = rate > 0 ? 'drifting-up' : 'drifting-down'; deltas = rate > 0 ? [0, -100] : [0, 100]; }
  }

  const tk = f.targets ? f.targets.kcal : null;
  // Adherence-neutral (as MacroFactor does): once the real expenditure is trusted, the next target
  // comes from it and the goal, not from whether last week's target was hit. The step is smoothed
  // to at most 150 kcal a week, in 50s; under 50 is no change.
  const ex = f.expenditure && (f.expenditure.confidence === 'high' || f.expenditure.confidence === 'medium') ? f.expenditure.kcal : null;
  const dataOk = !['need-goal', 'need-weigh-ins', 'need-logging'].includes(s);
  let recommended = null;
  if (ex && tk && dataOk) {
    const share = { recomp: s === 'gaining-fat' ? 0.9 : s === 'losing-too-fast' ? 1 : 0.95, lose: 0.8, gain: null, maintain: 1 }[f.goal];
    let want = f.goal === 'gain' ? ex + 250 : ex * share;
    // A loss never faster than 1% of body weight a week.
    if (f.weight.trend && f.goal === 'lose') want = Math.max(want, ex - (0.01 * f.weight.trend * KCAL_PER_KG_DAY));
    if (s === 'recover') want = Math.max(want, tk);
    const [lo, hi] = directionOf(s, f.goal);
    const step = Math.max(lo, Math.min(hi, Math.round((want - tk) / 50) * 50)) || 0;
    recommended = step;
    if (!deltas.includes(step)) deltas = [step, 0];
    else deltas = [step, ...deltas.filter(d => d !== step)];
    if (s === 'losing-too-fast' && want < tk) reasons.push('You are eating under your target: reaching it comes first.');
    if (s === 'gaining-too-fast' && want > tk) reasons.push('You are eating over your target: keeping to it comes first.');
    reasons.push(`Your real burn is about ${Math.round(ex)} kcal a day (${f.expenditure.confidence} confidence).`);
  }
  // Guards that no answer can talk round: a trainer's targets, one change a week, no cut after an
  // eating red flag, and the floors.
  const held = !!(f.holdUntil && f.holdUntil > f.today);
  let gated = null;
  if (held) gated = 'Your plan stays as it is for now, after what you shared.';
  else if (f.targetsFrom === 'plan') gated = 'Your targets come from your trainer\'s plan: ask them about any change.';
  else if (f.lastMoveOn && f.lastMoveOn > addDays(f.today, -7)) gated = `A change was applied on ${f.lastMoveOn}; the next one is possible from ${addDays(f.lastMoveOn, 7)}, so this one can be measured first.`;
  if (gated) { deltas = [0]; reasons.push(gated); }
  if (f.noCutUntil && f.noCutUntil >= f.today) { deltas = deltas.filter(d => d >= 0); reasons.push('No calorie cuts for now, after what you shared about eating. You can change that in Settings, under Data & backup.'); }
  const moves = (tk ? deltas : [0]).filter(d => d >= 0 || tk + d >= floorFor(f.sex)).map(d => ({ kcal: d, to: tk ? tk + d : null, recommended: d === recommended }));
  if (!moves.some(m => m.kcal === 0)) moves.push({ kcal: 0, to: tk, recommended: false });
  if (!tk) reasons.push('No calorie target set: the coach can only suggest one once targets exist.');
  // Protein for keeping or building muscle: 1.6 to 2.2 g per kg of trend weight, and its own button
  // when the target is missing or under the range.
  const kg = f.weight.trend;
  const protein = kg ? { min: Math.round(kg * 1.6), max: Math.round(kg * 2.2), suggested: Math.round(kg * (f.goal === 'recomp' || f.goal === 'lose' ? 1.8 : 1.6)) } : null;
  if (protein) protein.move = !held && f.targetsFrom !== 'plan' && (!f.targets || !f.targets.p || f.targets.p < protein.min) ? protein.suggested : null;
  // Steps: the week's average a day plus 2,000, in 500s, up to 15,000.
  const st = f.recovery && f.recovery.steps;
  const stepTarget = st && !held ? Math.min(15000, Math.round((st + 2000) / 500) * 500) : null;
  return { situation: s, reasons, moves, protein, stepTarget };
}
