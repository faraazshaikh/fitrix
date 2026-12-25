// The first setup: one question a screen, then the daily target it leads to (api/setup.js). It opens by
// itself once, from Today; later it is under Settings. Answers are kept as you go, in memory only, until
// Start sends them to the person's own server. The step is in the address, so the phone's back button
// goes one question back. English only.
import { Fragment, useEffect, useRef, useState } from 'react'
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { api } from '../lib/api.js'
import { MOBILE, nativePlatform } from '../lib/mobile.js'
import { todayISO } from '../lib/format.js'
import { addWeighIn } from '../lib/weigh-ins.js'
import { enableRead, loadHealth, setShareWeekly } from '../lib/health-sync.js'
import { importFromApp } from '../sheets.jsx'
import { fromMeasurementDisplay, latestMeasurement, lengthKey, toMeasurementDisplay } from '../lib/measurements.js'
import { navyBodyFat } from '../lib/body-calc.js'
import { NumberField } from '../components/ui.jsx'
import { ALLERGIES, CHEST_PAIN, DAYS, DAYS_NOTE, DIETS, EMPTY, EXPERIENCE, GOALS, INJURIES, JOBS, MEALS, MINUTES, PLACES, canClear, explain, goalNote, goalsOf, healthFor, healthNote, pickGoal, problem, reach, stepsFor, targetTitle, toggle, weightAtFat } from '../lib/setup.js'

const LB = 2.20462
const kgOf = (w, unit) => Math.round((unit === 'lb' ? w / LB : w) * 10) / 10
const post = (path, body = {}) => api(path, { method: 'POST', body: JSON.stringify(body) })
// What was answered so far, for whoever is signed in. Leaving the screen and coming back keeps it.
let draft = null
export const forgetDraft = () => { draft = null }

// `under`: what opens under a row once it is picked, by its id: the box under "Something else".
function Picks({ options, has, pick, under = {} }) {
  return options.map(([id, label]) => <Fragment key={id}><button type="button" className={'setup-pick' + (has(id) ? ' on' : '')} aria-pressed={has(id)} onClick={() => pick(id)}><span>{label}</span><i aria-hidden="true" /></button>
    {has(id) && under[id]}</Fragment>)
}
// `open`: it has just opened to be typed in, so the keyboard comes and it is not left behind the button.
function Box({ label, hint, value, onChange, open = false }) {
  const ref = useRef(null)
  useEffect(() => { if (open && !value) { ref.current.focus(); ref.current.scrollIntoView?.({ block: 'center' }) } }, [])
  return <textarea ref={ref} className="setup-box" rows={2} maxLength={200} aria-label={label} placeholder={hint} value={value} onChange={e => onChange(e.target.value)} />
}

/** The percentage, straight under "Reach a body fat %". Where someone is now comes after "About you". */
function GoalFat({ a, set, open }) {
  const row = useRef(null)
  useEffect(() => { if (open && !a.fat.goal) { row.current.querySelector('input').focus({ preventScroll: true }); row.current.scrollIntoView?.({ block: 'center' }) } }, [])
  return <label ref={row} className="calm-field"><span>To what?</span><NumberField nullable value={a.fat.goal} onChange={v => set({ fat: { ...a.fat, goal: v } })} placeholder="0" /><i>%</i></label>
}
/** Body fat now and wanted. Someone who does not know theirs measures it with a tape. */
function BodyFat({ a, set, S }) {
  const key = lengthKey(S), unit = key === 'lb' ? 'in' : 'cm'
  const shown = k => { const m = latestMeasurement(S, k); return m ? toMeasurementDisplay(m.value, key) : null }
  const [tape, setTape] = useState(null)
  const fat = patch => set({ fat: { ...a.fat, ...patch } })
  const measure = next => {
    setTape(next)
    const cm = x => (x == null ? null : fromMeasurementDisplay(x, key))
    const pct = navyBodyFat({ sex: a.sex, waistCm: cm(next.waist), neckCm: cm(next.neck), hipCm: cm(next.hips), heightCm: a.heightCm })
    if (pct != null) fat({ now: pct })
  }
  // What was measured before is filled in.
  const open = () => (tape ? setTape(null) : measure({ waist: shown('waist'), neck: shown('neck'), hips: shown('hips') }))
  const wrong = problem('fat', a), kg = wrong == null ? weightAtFat(a.weightKg, a.fat.now, a.fat.goal) : null
  return <>
    <h1 className="setup-title">Body fat</h1>
    <label className="calm-field"><span>Now</span><NumberField nullable value={a.fat.now} onChange={v => fat({ now: v })} placeholder="0" /><i>%</i></label>
    <label className="calm-field"><span>Goal</span><NumberField nullable value={a.fat.goal} onChange={v => fat({ goal: v })} placeholder="0" /><i>%</i></label>
    <button type="button" className={'setup-pick' + (tape ? ' on' : '')} aria-pressed={!!tape} onClick={open}><span>Measure it with a tape</span><i aria-hidden="true" /></button>
    {tape && [['waist', 'Waist'], ['neck', 'Neck'], ...(a.sex === 'female' ? [['hips', 'Hips']] : [])].map(([k, l]) => <label key={k} className="calm-field"><span>{l}</span><NumberField nullable value={tape[k] ?? null} onChange={v => measure({ ...tape, [k]: v })} placeholder="0" /><i>{unit}</i></label>)}
    <p className="calm-note" role={wrong ? 'alert' : undefined}>{wrong || (kg != null ? `About ${Math.round((a.weightKg - kg) * 10) / 10} kg of fat to lose, to about ${Math.round(kg)} kg.` : tape ? 'Waist at the navel, neck just under the Adam\'s apple. A tape is often a few % off.' : 'A smart scale or a tape gives you a rough number.')}</p>
  </>
}
function Choose({ label, options, value, onChange }) {
  return <label className="calm-field"><span>{label}</span>
    <select value={value} onChange={e => onChange(options.find(o => String(o[0]) === e.target.value)?.[0] ?? '')}>
      {!options.some(o => o[0] === value) && <option value="">Choose</option>}
      {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
    </select></label>
}

/** Old data: what Fitrix can really read today. */
function OldData({ old, setOld }) {
  const S = useStore(s => s.S)
  const toast = useUI(s => s.toast)
  const file = useRef(null)
  const [android, setAndroid] = useState(false)
  const [band, setBand] = useState(false)
  const [added, setAdded] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (MOBILE) nativePlatform().then(async p => { if (p !== 'android') return; setAndroid(true); const h = await loadHealth(); setBand(!!h.readDaily && !!h.shareWeekly) }).catch(() => {})
  }, [])
  const some = added || band || S.workouts.length > 0 || S.bodyweight.length > 0
  useEffect(() => { if (some && !old) setOld('some') }, [some])
  const connect = async () => {
    setBusy(true)
    try {
      const get = () => useStore.getState().S
      const r = await enableRead('daily', get)
      if (!r.ok) return toast(r.reason === 'denied' ? 'Allow it in Health Connect first.' : 'Health Connect is not ready on this phone.')
      const h = await setShareWeekly(true, get)
      setBand(!!h.shareWeekly)
    } catch { toast('Could not connect. You can do it later in Settings.') } finally { setBusy(false) }
  }
  const have = [[S.workouts, 'workout'], [S.bodyweight, 'weigh-in'], [S.measurements || [], 'day of measurements', 'days of measurements']].filter(([l]) => l.length).map(([l, one, more = one + 's']) => `${l.length} ${l.length === 1 ? one : more}`)
  const row = (label, hint, onClick, on = false) => <button type="button" className={'setup-pick' + (on ? ' on' : '')} disabled={!onClick || busy} onClick={onClick || undefined}><span>{label}</span><em>{hint}</em></button>
  return <>
    <h1 className="setup-title">Do you have old data?</h1>
    {row('Strong, Hevy, FitNotes', added ? 'Added' : 'Add file', () => file.current.click(), added)}
    {android ? row('Mi Fitness', band ? 'Added' : 'Connect', connect, band) : row('Mi Fitness', 'In the phone app')}
    {row('Fittr', 'Not yet')}
    <Picks options={[['no', 'No old data']]} has={() => old === 'no'} pick={() => setOld(old !== 'no' ? 'no' : some ? 'some' : '')} />
    <input ref={file} type="file" hidden aria-label="File from another app" accept=".csv,.xml,.json,text/csv,text/xml,application/json"
      onChange={e => { const f = e.target.files[0]; if (f) importFromApp(f, () => setAdded(true)); e.target.value = '' }} />
    <p className="calm-note">A file brings your old workouts and weight. Mi Fitness brings your steps and sleep, and their weekly averages go to your own Fitrix server.</p>
    {have.length > 0 && <p className="calm-note">In Fitrix now: {have.join(', ')}.</p>}
  </>
}

export default function Setup() {
  const nav = useNavigate()
  const [params] = useSearchParams()
  const user = useStore(s => s.user)
  const S = useStore(s => s.S)
  const update = useStore(s => s.update)
  const toast = useUI(s => s.toast)
  const [state, setState] = useState(() => (draft?.uid === user?.id ? draft.state : null))   // new | skipped | done
  const [a, setA] = useState(() => (draft?.uid === user?.id ? draft.a : null))
  const [err, setErr] = useState(null)
  const [result, setResult] = useState(null)
  const [busy, setBusy] = useState(false)
  const [tapped, setTapped] = useState(false)   // a goal was tapped here, not only filled in from before

  const steps = stepsFor(a || EMPTY)
  const want = Math.max(0, Math.min(steps.length - 1, parseInt(params.get('q'), 10) - 1 || 0))
  const load = async () => {
    setErr(null)
    try {
      const r = await api('/api/setup')
      // Back, after it was finished: there is nothing half done to return to.
      if (r.state === 'done' && want > 0) return nav('/home', { replace: true })
      const last = S.bodyweight.at(-1)
      const had = r.answers, fat = latestMeasurement(S, 'bodyFat')?.value
      const now = { ...EMPTY, ...(fat ? { fat: { now: fat, goal: null } } : {}), ...had, ...(had ? { goals: goalsOf(had), none: { injuries: !had.injuries?.length, allergies: !had.allergies?.length, health: !had.health?.length }, old: 'seen' } : {}), ...(last ? { weightKg: kgOf(last.w, S.unit) } : {}) }
      draft = { uid: user.id, state: r.state, a: now }
      setState(r.state); setA(now)
    } catch (e) { setErr(e.data?.code === 'damaged' ? e.message : 'Your Fitrix server could not be reached.') }
  }
  useEffect(() => { if (user && !a) load() }, [user?.id])
  useEffect(() => { if (a && user) draft = { uid: user.id, state, a } }, [a])

  const i = a ? Math.min(want, reach(a)) : 0
  const step = steps[i]
  useEffect(() => { window.scrollTo?.(0, 0) }, [i])
  const work = async () => {
    setResult(null); setErr(null)
    try { setResult(await post('/api/setup/preview', { answers: a })) }
    catch (e) { setErr(e.data?.code ? e.message : 'Your Fitrix server could not be reached. Your answers are still here.') }
  }
  useEffect(() => { if (a && step === 'target') work() }, [step, !!a])

  if (!user) return <Navigate to="/train" replace />
  const set = patch => setA(x => ({ ...x, ...patch }))
  const leave = to => { draft = null; nav(to, { replace: true }) }
  const back = () => { if (i === 0) return leave('/settings'); if (window.history.state?.idx > 0) nav(-1); else nav('/setup?q=' + i, { replace: true }) }
  const skip = async () => { setBusy(true); try { await post('/api/setup/skip'); leave('/home') } catch { toast('Your Fitrix server could not be reached.') } finally { setBusy(false) } }
  const save = async () => {
    setBusy(true)
    try {
      await post('/api/setup', { answers: a })
      // The weight they typed is a weigh-in, unless it is the one Fitrix already had.
      const last = S.bodyweight.at(-1)
      if (!last || kgOf(last.w, S.unit) !== a.weightKg) update(s => { addWeighIn(s, { d: todayISO(), at: new Date().toTimeString().slice(0, 5), w: s.unit === 'lb' ? a.weightKg * LB : a.weightKg }) })
      // The weight a body fat goal stands for is the goal line on the weight graph.
      if (result.fat) update(s => { s.targetW = Math.round(result.fat.toKg * (s.unit === 'lb' ? LB : 1) * 10) / 10 })
      leave('/home')
    } catch (e) { toast(e.data?.code ? e.message : 'Your Fitrix server could not be reached. Nothing was saved yet.') } finally { setBusy(false) }
  }

  const top = <div className="calm-top">
    {i > 0 || state === 'done' ? <button type="button" className="calm-corner" data-back="" onClick={back}>Back</button> : <span />}
    {i === 0 && a && state !== 'done' && <button type="button" className="calm-corner" disabled={busy} onClick={skip}>Skip</button>}</div>
  if (!a) return <div className="calm setup">{top}{err && <div role="alert"><p className="calm-note">{err}</p><button type="button" className="calm-link" onClick={load}>Try again</button>
    <button type="button" className="calm-link quiet" onClick={() => leave('/train')}>Go to Train</button></div>}</div>

  const wrong = problem(step, a)
  const goals = goalsOf(a)
  const box = (key, label, hint, open = true) => <Box label={label} hint={hint} open={open} value={a[key]} onChange={v => set({ [key]: v })} />
  const many = (key, options, none, under) => <Picks options={[...options, ['none', none]]} under={under}
    has={id => (id === 'none' ? !!a.none[key] && !a[key].length : a[key].includes(id))}
    pick={id => set(id === 'none' ? { [key]: [], none: { ...a.none, [key]: true }, ...(key === 'health' ? { doctorOk: false } : {}) } : { [key]: toggle(a[key], id), none: { ...a.none, [key]: false }, ...(key === 'health' ? { doctorOk: false } : {}) })} />
  const said = result && explain(a, result)

  return <div className="calm setup">
    {top}
    <div className="setup-line" role="progressbar" aria-label="Setup" aria-valuemin={1} aria-valuemax={steps.length} aria-valuenow={i + 1}><span style={{ width: (i + 1) / steps.length * 100 + '%' }} /></div>
    <div className="setup-body" key={step}>
      {step === 'goal' && <><h1 className="setup-title">What do you want to achieve?</h1>
        <p className="calm-label setup-hint">Pick one or more.</p>
        <Picks options={GOALS} has={id => goals.includes(id)} pick={id => { setTapped(true); set(pickGoal(a, id)) }} under={{ fat: <GoalFat a={a} set={set} open={tapped} /> }} />
        {(wrong || goals.length > 0) && <p className="calm-note" role={wrong ? 'alert' : undefined}>{wrong || goalNote(goals)}</p>}</>}
      {step === 'old' && <OldData old={a.old} setOld={v => set({ old: v })} />}
      {step === 'fat' && <BodyFat a={a} set={set} S={S} />}
      {step === 'about' && <><h1 className="setup-title">About you</h1>
        <Choose label="Sex" options={[['male', 'Male'], ['female', 'Female']]} value={a.sex} onChange={v => set({ sex: v, ...(v === 'male' ? { health: a.health.filter(h => h !== 'pregnant') } : {}) })} />
        <label className="calm-field"><span>Date of birth</span><input type="date" min="1926-01-01" max={todayISO()} value={a.dob} onChange={e => set({ dob: e.target.value })} /></label>
        <label className="calm-field"><span>Height</span><NumberField nullable value={a.heightCm} onChange={v => set({ heightCm: v })} placeholder="0" /><i>cm</i></label>
        <label className="calm-field"><span>Weight</span><NumberField nullable value={a.weightKg} onChange={v => set({ weightKg: v })} placeholder="0" /><i>kg</i></label>
        <p className="calm-note" role={wrong ? 'alert' : undefined}>{wrong || 'Used to work out what you burn. You need to be 18 or over.'}</p></>}
      {step === 'training' && <><h1 className="setup-title">Workout preference</h1>
        <Choose label="Where" options={PLACES} value={a.place} onChange={v => set({ place: v })} />
        <Choose label="Days a week" options={DAYS} value={a.days} onChange={v => set({ days: v })} />
        <Choose label="Time" options={MINUTES} value={a.minutes} onChange={v => set({ minutes: v })} />
        <Choose label="Experience" options={EXPERIENCE} value={a.experience} onChange={v => set({ experience: v })} />
        <Choose label="Job" options={JOBS} value={a.job} onChange={v => set({ job: v })} />
        <p className="calm-note">{DAYS_NOTE}</p></>}
      {step === 'injuries' && <><h1 className="setup-title">Any injuries?</h1>{many('injuries', INJURIES, 'None', { other: box('injuryNote', 'What is it?', 'What is it, and which side?') })}
        <p className="calm-note">Kept for your workout plan, which Fitrix does not make yet. Until then, leave out what hurts.</p></>}
      {step === 'allergies' && <><h1 className="setup-title">Any allergies?</h1>{many('allergies', ALLERGIES, 'None', { other: box('allergyNote', 'What are you allergic to?', 'Sesame, mushroom') })}
        <p className="calm-note">Fitrix warns you about foods that may contain these. It can miss some, so always check the label too.</p></>}
      {step === 'food' && <><h1 className="setup-title">Dietary preference</h1>
        <Picks options={DIETS} has={id => a.diet === id} pick={id => set({ diet: id })} under={{ other: box('dietNote', 'How do you eat?', 'Pescatarian, no beef') }} />
        <div className="setup-gap" />
        <Choose label="Meals a day" options={MEALS} value={a.meals} onChange={v => set({ meals: v })} />
        <p className="setup-label" aria-hidden="true">Don't like</p>{box('dislikes', 'Foods you don\'t like', 'Optional. Okra, liver', false)}</>}
      {step === 'health' && <><h1 className="setup-title">Do any of these apply?</h1>{many('health', healthFor(a.sex), 'None of these', { 'chest-pain': <p className="setup-warn" role="alert">{CHEST_PAIN}</p> })}
        {canClear(a.health) && <><div className="setup-gap" /><Picks options={[['ok', 'My doctor is fine with my goal']]} has={() => a.doctorOk} pick={() => set({ doctorOk: !a.doctorOk })} /></>}
        <p className="calm-note">{healthNote(a)}</p></>}
      {step === 'target' && <div className="calm-mid" aria-live="polite">
        {err ? <div role="alert"><p className="calm-label">{err}</p><button type="button" className="calm-link" onClick={work}>Try again</button></div>
          : said && <>
            <h1 className="calm-quiet">{targetTitle(a)}</h1>
            {result.targets ? <><span className="calm-num setup-num" style={{ marginTop: 20 }}>{result.targets.kcal.toLocaleString('en-GB')}</span>
              <p className="calm-label">calories a day{result.targets.p ? `, with ${result.targets.p} g protein` : ''}</p></>
              : <p className="calm-title long" style={{ marginTop: 20 }}>No calorie target</p>}
            <div className="setup-why"><p>{said.why}</p>{said.way && <p>{said.way}</p>}{said.doctor && <p className="strong">{said.doctor}</p>}{said.tune && <p>{said.tune}</p>}</div>
          </>}
      </div>}
    </div>
    <div className="calm-foot"><button type="button" className="calm-do" disabled={wrong != null || busy || (step === 'target' && !result)}
      onClick={() => (step === 'target' ? save() : nav('/setup?q=' + (i + 2)))}>{step === 'target' ? 'Start' : 'Continue'}</button></div>
  </div>
}
