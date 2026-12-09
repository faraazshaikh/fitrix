import { useEffect, useRef, useState } from 'react'
import { useUI } from '../store/useUI.js'
import { api } from '../lib/api.js'
import { confirmSheet } from '../sheets.jsx'
import { Button, TextField } from './ui.jsx'
import {
  ACTIVITIES, GOALS, ADJUST, blankMeal, formFromPlan, inputsOf, bodyOf, previewReady, targetLine, refusal,
} from '../lib/nutrition-form.js'
import '../admin.css'

// A trainer's nutrition section on a trainee's screen (api/nutrition.js, docs/dev/trainers-nutrition.md):
// the plan they have, how much of it they ate, and the form to write or change it. The server works out
// the numbers and refuses an unsafe one; this only asks. English-only like the rest of the trainer pages.

const post = (url, body) => api(url, { method: 'POST', body: JSON.stringify(body) })

function PlanForm({ user, plan, lastWeightKg, done, close }) {
  const toast = useUI(s => s.toast)
  const [f, setF] = useState(() => formFromPlan(plan, lastWeightKg))
  const [targets, setTargets] = useState(null)
  const [problem, setProblem] = useState(null)
  const [busy, setBusy] = useState(false)
  const seq = useRef(0)
  const set = patch => setF(x => ({ ...x, ...patch }))
  const setMeal = (key, patch) => setF(x => ({ ...x, meals: x.meals.map(m => (m.key === key ? { ...m, ...patch } : m)) }))

  // The same maths as saving, asked for as the form is filled in, so the numbers are seen before Send.
  useEffect(() => {
    if (!previewReady(f)) { setTargets(null); setProblem(null); return }
    const mine = ++seq.current
    const timer = setTimeout(() => {
      post('/api/trainer/nutrition/preview', { inputs: inputsOf(f) })
        .then(r => { if (mine === seq.current) { setTargets(r.targets); setProblem(null) } })
        .catch(e => { if (mine === seq.current) { setTargets(null); setProblem(refusal(e)) } })
    }, 350)
    return () => clearTimeout(timer)
  }, [f.sex, f.age, f.heightCm, f.weightKg, f.activity, f.goal, f.adjust, f.bodyFat])

  const save = () => {
    if (busy) return
    setBusy(true)
    post('/api/trainer/trainee/nutrition', { id: user.id, ...bodyOf(f) })
      .then(() => { toast(user.name + ' gets the plan'); done(); close() })
      .catch(e => { setBusy(false); setProblem(refusal(e)) })
  }
  const range = ADJUST[f.goal]
  return <>
    <h3>{plan ? 'Update the nutrition plan' : 'Nutrition plan for ' + user.name}</h3>
    <div className="adm-hint" style={{ marginTop: 0 }}>This is a coach's plan, not medical advice. Type what you know about {user.name}; the daily numbers are worked out for you and cannot be typed in.</div>

    <div className="adm-field"><label>Sex</label>
      <select className="adm-select" value={f.sex} onChange={e => set({ sex: e.target.value })}>
        <option value="">Choose…</option><option value="female">Female</option><option value="male">Male</option>
      </select></div>
    <div className="adm-field"><label>Age</label><TextField value={f.age} inputMode="numeric" maxLength={3} onChange={e => set({ age: e.target.value })} /></div>
    <div className="adm-field"><label>Height (cm)</label><TextField value={f.heightCm} inputMode="decimal" maxLength={5} onChange={e => set({ heightCm: e.target.value })} /></div>
    <div className="adm-field"><label>Weight (kg)</label><TextField value={f.weightKg} inputMode="decimal" maxLength={5} onChange={e => set({ weightKg: e.target.value })} /></div>
    <div className="adm-field"><label>Training and activity</label>
      <select className="adm-select" value={f.activity} onChange={e => set({ activity: e.target.value })}>
        {ACTIVITIES.map(a => <option key={a.value} value={a.value}>{a.label}</option>)}
      </select></div>
    <div className="adm-field"><label>Goal</label>
      <select className="adm-select" value={f.goal} onChange={e => set({ goal: e.target.value, adjust: '' })}>
        {GOALS.map(g => <option key={g.value} value={g.value}>{g.label}</option>)}
      </select></div>
    {f.goal !== 'maintain' && <div className="adm-field"><label>Calories a day {f.goal === 'lose' ? 'below' : 'above'} maintenance (optional)</label>
      <TextField value={f.adjust} inputMode="numeric" placeholder={String(range.def)} maxLength={5} onChange={e => set({ adjust: e.target.value })} />
      <div className="adm-hint">{range.min} to {range.max}. Left empty it is {range.def}.</div></div>}
    <div className="adm-field"><label>Body fat % (optional)</label><TextField value={f.bodyFat} inputMode="decimal" maxLength={4} onChange={e => set({ bodyFat: e.target.value })} />
      <div className="adm-hint">With it the lean-mass formula is used.</div></div>

    <div className="adm-lead" style={{ margin: '12px 0 4px' }}>{targets ? targetLine(targets) : 'Daily targets appear here once the numbers above are filled in.'}</div>

    <h4 className="sec">Meals</h4>
    {f.meals.map((m, k) => <div key={m.key} className="adm-field" style={{ borderTop: '1px solid var(--sep)', paddingTop: 8 }}>
      <label>Meal {k + 1}</label>
      <TextField value={m.name} placeholder="Breakfast" maxLength={40} onChange={e => setMeal(m.key, { name: e.target.value })} />
      <TextField value={m.time} placeholder="Time, like 08:00 (optional)" maxLength={5} onChange={e => setMeal(m.key, { time: e.target.value })} />
      <textarea className="input" rows={3} value={m.itemsText} placeholder={'One food per line\n3 eggs\n2 slices of toast'} onChange={e => setMeal(m.key, { itemsText: e.target.value })} />
      <TextField value={m.kcal} inputMode="numeric" placeholder="Calories in this meal (optional)" maxLength={4} onChange={e => setMeal(m.key, { kcal: e.target.value })} />
      {f.meals.length > 1 && <button type="button" className="btn" onClick={() => setF(x => ({ ...x, meals: x.meals.filter(y => y.key !== m.key) }))}>Remove meal {k + 1}</button>}
    </div>)}
    {f.meals.length < 8 && <Button variant="ghost" icon="plus" onClick={() => setF(x => ({ ...x, meals: [...x.meals, blankMeal()] }))}>Add a meal</Button>}

    <div className="adm-field"><label>Allergies, dislikes, notes for {user.name}</label>
      <textarea className="input" rows={3} maxLength={600} value={f.note} onChange={e => set({ note: e.target.value })} placeholder="No peanuts. Does not eat fish." />
      <div className="adm-hint">Nothing checks the meals against this. It is shown to {user.name} on top of the plan, and checking is your job.</div></div>

    {problem && <div className="adm-hint" style={{ color: 'var(--red)' }} role="alert">{problem}</div>}
    <div style={{ height: 10 }} />
    <Button variant="primary" disabled={busy || !targets} onClick={save}>{plan ? 'Send the update' : 'Send the plan'}</Button>
  </>
}

// The section on a trainee's sheet. `waiting`: the trainee has not yet seen who their trainer is, so
// the meals they ticked are not shown (the plan itself is still the trainer's own work).
export default function NutritionTrainer({ user, lastWeightKg }) {
  const toast = useUI(s => s.toast)
  const openSheet = useUI(s => s.openSheet)
  const [d, setD] = useState(null)
  const [err, setErr] = useState(null)
  const load = () => api('/api/trainer/trainee/nutrition?id=' + encodeURIComponent(user.id)).then(setD).catch(e => setErr(e.message))
  useEffect(() => { load() }, [user.id])
  if (err) return <div className="adm-hint">Could not load the nutrition plan: {err}</div>
  if (!d) return null
  const plan = d.plan
  const open = () => openSheet(close => <PlanForm user={user} plan={plan} lastWeightKg={lastWeightKg} done={load} close={close} />)
  const take = () => confirmSheet({
    title: 'Take back the nutrition plan?',
    message: user.name + ' loses it on their next visit to the app. The meals they ticked stay theirs.',
    confirmText: 'Take back', danger: true,
    onConfirm: () => post('/api/trainer/trainee/nutrition/remove', { id: user.id }).then(() => { toast('Plan taken back'); load() }).catch(e => toast(e.message)),
  })
  return <>
    <h4 className="sec">Nutrition</h4>
    {plan ? <div className="card" style={{ marginBottom: 8 }}>
      <div className="small" style={{ fontWeight: 600 }}>{targetLine(plan.targets)}</div>
      <div className="dim small" style={{ marginTop: 2 }}>{plan.meals.length} {plan.meals.length === 1 ? 'meal' : 'meals'} · updated {new Date(plan.updatedAt).toLocaleDateString('en-GB')}</div>
      {d.adherence && d.adherence.percent != null && <div className="small" style={{ marginTop: 4 }}>Ate {d.adherence.percent}% of the planned meals over the last {d.adherence.days} days ({d.adherence.eaten} of {d.adherence.planned}).</div>}
      {d.waiting && <div className="dim small" style={{ marginTop: 4 }}>You see what {user.name} ticked once they have opened the app.</div>}
      <div className="row" style={{ gap: 8, marginTop: 8 }}>
        <Button size="sm" onClick={open}>Update the plan</Button>
        <Button size="sm" variant="ghost" onClick={take}>Take back</Button>
      </div>
    </div> : <>
      <div className="adm-empty">No nutrition plan yet.</div>
      <Button size="sm" icon="plus" onClick={open}>Write a nutrition plan</Button>
    </>}
  </>
}
