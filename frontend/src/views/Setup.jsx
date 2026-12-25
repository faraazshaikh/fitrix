// The first setup: one question a screen, then the daily target it leads to (api/setup.js). It opens by
// itself once, from Today; later it is under Settings. Answers are kept as you go, in memory only, until
// Start sends them to the person's own server. The step is in the address, so the phone's back button
// goes one question back. English only.
import { useEffect, useRef, useState } from 'react'
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { api } from '../lib/api.js'
import { MOBILE, nativePlatform } from '../lib/mobile.js'
import { todayISO } from '../lib/format.js'
import { addWeighIn } from '../lib/weigh-ins.js'
import { enableRead, loadHealth, setShareWeekly } from '../lib/health-sync.js'
import { importFromApp } from '../sheets.jsx'
import { NumberField } from '../components/ui.jsx'
import { ALLERGIES, DAYS, DIETS, EMPTY, EXPERIENCE, GOALS, HEALTH, INJURIES, JOBS, MEALS, MINUTES, PLACES, STEPS, daysNote, explain, problem, reach, targetTitle, toggle } from '../lib/setup.js'

const LB = 2.20462
const kgOf = (w, unit) => Math.round((unit === 'lb' ? w / LB : w) * 10) / 10
const post = (path, body = {}) => api(path, { method: 'POST', body: JSON.stringify(body) })
// What was answered so far, for whoever is signed in. Leaving the screen and coming back keeps it.
let draft = null
export const forgetDraft = () => { draft = null }

function Picks({ options, has, pick }) {
  return options.map(([id, label]) => <button key={id} type="button" className={'setup-pick' + (has(id) ? ' on' : '')} aria-pressed={has(id)} onClick={() => pick(id)}><span>{label}</span><i aria-hidden="true" /></button>)
}
function Choose({ label, options, value, onChange }) {
  return <label className="calm-field"><span>{label}</span>
    <select value={value} onChange={e => onChange(options.find(o => String(o[0]) === e.target.value)?.[0] ?? '')}>
      {!options.some(o => o[0] === value) && <option value="">Choose</option>}
      {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
    </select></label>
}

/** Old data: what Fitrix can really read today. */
function OldData({ onSome }) {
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
  const some = added || band || S.workouts.length > 0
  useEffect(() => { onSome(some) }, [some])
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
  const row = (label, hint, onClick, on = false) => <button type="button" className={'setup-pick' + (on ? ' on' : '')} disabled={!onClick || busy} onClick={onClick || undefined}><span>{label}</span><em>{hint}</em></button>
  return <>
    <h1 className="setup-title">Do you have old data?</h1>
    {row('Strong, Hevy, FitNotes', added ? 'Added' : 'Add file', () => file.current.click(), added)}
    {android ? row('Mi Fitness', band ? 'Added' : 'Connect', connect, band) : row('Mi Fitness', 'In the phone app')}
    {row('Fittr', 'Not yet')}
    <input ref={file} type="file" hidden aria-label="File from another app" accept=".csv,.xml,.json,text/csv,text/xml,application/json"
      onChange={e => { const f = e.target.files[0]; if (f) importFromApp(f, () => setAdded(true)); e.target.value = '' }} />
    <p className="calm-note">A file brings your old workouts and weight. Mi Fitness brings your steps and sleep, and their weekly averages go to your own Fitrix server.</p>
    {S.workouts.length > 0 && <p className="calm-note">{S.workouts.length} {S.workouts.length === 1 ? 'workout is' : 'workouts are'} in Fitrix now.</p>}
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
  const [old, setOld] = useState(false)   // whether there is old data in Fitrix

  const want = Math.max(0, Math.min(STEPS.length - 1, parseInt(params.get('q'), 10) - 1 || 0))
  const load = async () => {
    setErr(null)
    try {
      const r = await api('/api/setup')
      // Back, after it was finished: there is nothing half done to return to.
      if (r.state === 'done' && want > 0) return nav('/home', { replace: true })
      const last = S.bodyweight.at(-1)
      const now = { ...EMPTY, ...r.answers, ...(last ? { weightKg: kgOf(last.w, S.unit) } : {}) }
      draft = { uid: user.id, state: r.state, a: now }
      setState(r.state); setA(now)
    } catch (e) { setErr(e.data?.code === 'damaged' ? e.message : 'Your Fitrix server could not be reached.') }
  }
  useEffect(() => { if (user && !a) load() }, [user?.id])
  useEffect(() => { if (a && user) draft = { uid: user.id, state, a } }, [a])

  const i = a ? Math.min(want, reach(a)) : 0
  const step = STEPS[i]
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
      leave('/home')
    } catch (e) { toast(e.data?.code ? e.message : 'Your Fitrix server could not be reached. Nothing was saved yet.') } finally { setBusy(false) }
  }

  const top = <div className="calm-top">
    {i > 0 || state === 'done' ? <button type="button" className="calm-corner" data-back="" onClick={back}>Back</button> : <span />}
    {i === 0 && a && state !== 'done' && <button type="button" className="calm-corner" disabled={busy} onClick={skip}>Skip</button>}</div>
  if (!a) return <div className="calm setup">{top}{err && <div role="alert"><p className="calm-note">{err}</p><button type="button" className="calm-link" onClick={load}>Try again</button>
    <button type="button" className="calm-link quiet" onClick={() => leave('/train')}>Go to Train</button></div>}</div>

  const wrong = problem(step, a)
  const goal = GOALS.find(g => g[0] === a.goal)
  const none = { injuries: 'No injuries', allergies: 'No allergies', health: 'None of these' }[step]
  const many = (key, options) => <Picks options={options} has={id => a[key].includes(id)} pick={id => set({ [key]: toggle(a[key], id) })} />
  const said = result && explain(a, result)

  return <div className="calm setup">
    {top}
    <div className="setup-line" role="progressbar" aria-label="Setup" aria-valuemin={1} aria-valuemax={STEPS.length} aria-valuenow={i + 1}><span style={{ width: (i + 1) / STEPS.length * 100 + '%' }} /></div>
    <div className="setup-body" key={step}>
      {step === 'goal' && <><h1 className="setup-title">What do you want to achieve?</h1>
        <Picks options={GOALS} has={id => a.goal === id} pick={id => set({ goal: id })} />
        {goal && <p className="calm-note">{goal[2]}</p>}</>}
      {step === 'old' && <OldData onSome={setOld} />}
      {step === 'about' && <><h1 className="setup-title">About you</h1>
        <Choose label="Sex" options={[['male', 'Male'], ['female', 'Female']]} value={a.sex} onChange={v => set({ sex: v })} />
        <label className="calm-field"><span>Date of birth</span><input type="date" min="1926-01-01" max={todayISO()} value={a.dob} onChange={e => set({ dob: e.target.value })} /></label>
        <label className="calm-field"><span>Height</span><NumberField nullable value={a.heightCm} onChange={v => set({ heightCm: v })} placeholder="0" /><i>cm</i></label>
        <label className="calm-field"><span>Weight</span><NumberField nullable value={a.weightKg} onChange={v => set({ weightKg: v })} placeholder="0" /><i>kg</i></label>
        <p className="calm-note" role={wrong ? 'alert' : undefined}>{wrong || 'Used to work out what you burn. You need to be 18 or over.'}</p></>}
      {step === 'training' && <><h1 className="setup-title">Gym or home workout</h1>
        <Choose label="Where" options={PLACES} value={a.place} onChange={v => set({ place: v })} />
        <Choose label="Days a week" options={DAYS} value={a.days} onChange={v => set({ days: v })} />
        <Choose label="Time" options={MINUTES} value={a.minutes} onChange={v => set({ minutes: v })} />
        <Choose label="Experience" options={EXPERIENCE} value={a.experience} onChange={v => set({ experience: v })} />
        <Choose label="Job" options={JOBS} value={a.job} onChange={v => set({ job: v })} />
        <p className="calm-note">{daysNote(a.days)}</p></>}
      {step === 'injuries' && <><h1 className="setup-title">Any injuries?</h1>{many('injuries', INJURIES)}
        <p className="calm-note">Kept for your workout plan, which Fitrix does not make yet. Until then, leave out what hurts.</p></>}
      {step === 'allergies' && <><h1 className="setup-title">Any allergies?</h1>{many('allergies', ALLERGIES)}
        <p className="calm-note">Fitrix warns you about foods that may contain these. It can miss some, so always check the label too.</p></>}
      {step === 'food' && <><h1 className="setup-title">Dietary preference</h1>
        <Picks options={DIETS} has={id => a.diet === id} pick={id => set({ diet: id })} />
        <div className="setup-gap" />
        <Choose label="Meals a day" options={MEALS} value={a.meals} onChange={v => set({ meals: v })} />
        <label className="calm-field"><span>Don't like</span><input type="text" maxLength={200} placeholder="Optional" value={a.dislikes} onChange={e => set({ dislikes: e.target.value })} /></label></>}
      {step === 'health' && <><h1 className="setup-title">Do any of these apply?</h1>{many('health', HEALTH)}
        <p className="calm-note">{a.health.length ? 'Fitrix won\'t cut your calories. Please see a doctor before you start.' : 'Your answers stay on your own Fitrix server.'}</p></>}
      {step === 'target' && <div className="calm-mid" aria-live="polite">
        {err ? <div role="alert"><p className="calm-label">{err}</p><button type="button" className="calm-link" onClick={work}>Try again</button></div>
          : said && <>
            <h1 className="calm-quiet">{targetTitle(a.goal)}</h1>
            {result.targets ? <><span className="calm-num setup-num" style={{ marginTop: 20 }}>{result.targets.kcal.toLocaleString('en-GB')}</span>
              <p className="calm-label">calories a day, with {result.targets.p} g protein</p></>
              : <p className="calm-title long" style={{ marginTop: 20 }}>No calorie target</p>}
            <div className="setup-why"><p>{said.why}</p>{said.doctor && <p className="strong">{said.doctor}</p>}{said.tune && <p>{said.tune}</p>}</div>
          </>}
      </div>}
    </div>
    <button type="button" className="calm-do" disabled={wrong != null || busy || (step === 'target' && !result)}
      onClick={() => (step === 'target' ? save() : nav('/setup?q=' + (i + 2)))}>{step === 'target' ? 'Start' : step === 'old' && !old ? 'No old data' : none && !a[step].length ? none : 'Continue'}</button>
  </div>
}
