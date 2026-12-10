// The trainee's intake: a few short pages of answers their trainer uses to plan their training (api/intake.js,
// docs/dev/trainers-intake.md). Only people with a trainer see it. Ticks, not typing, wherever a tick will do.
// English only.
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { api } from '../lib/api.js'
import {
  PAGES, GOALS, GYMS, EXPERIENCE, JOBS, MINUTES, INJURIES, ALLERGIES, SAFETY, DIETS,
  emptyForm, fromServer, pageProblem, toBody, toggle, needsDoctor, daysNote
} from '../lib/intake-form.js'
import { Button, Check, NumberField, Row, Section, Segmented, Stepper, TextArea, TextField } from '../components/ui.jsx'

function Pick({ title, options, value, onChange }) {
  return <Section title={title}>
    {options.map(([id, label]) => <Row key={id} title={label} accessory={value === id ? 'check' : 'none'} onClick={() => onChange(id)} />)}
  </Section>
}

function Ticks({ title, footer, options, values, onChange }) {
  return <Section title={title} footer={footer}>
    {options.map(([id, label]) => <Row key={id} title={label} onClick={() => onChange(toggle(values, id))}>
      <Check checked={values.includes(id)} onChange={() => onChange(toggle(values, id))} label={label} />
    </Row>)}
  </Section>
}

export default function TraineeIntake() {
  const user = useStore(s => s.user)
  const nav = useNavigate()
  const toast = useUI(s => s.toast)
  const [f, setF] = useState(null)
  const [page, setPage] = useState(0)
  const [aiOn, setAiOn] = useState(false)
  const [problem, setProblem] = useState(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)

  useEffect(() => {
    if (!user) return
    api('/api/intake').then(r => { setF(fromServer(r.intake)); setAiOn(!!r.aiAvailable); if (!r.trainer) setErr('You do not have a trainer yet.') })
      .catch(e => setErr(e.message || 'Could not load'))
  }, [user?.id])

  if (!user) return <div className="narrow"><div className="hdr"><h1>Your answers</h1></div>
    <div className="card"><div className="muted">Sign in to your Fitrix server to answer your trainer's questions.</div></div></div>
  if (err) return <div className="narrow"><div className="hdr"><h1>Your answers</h1></div><div className="card"><div className="muted">{err}</div></div></div>
  if (!f) return <div className="narrow"><div className="hdr"><h1>Your answers</h1></div></div>

  const set = patch => { setF(x => ({ ...x, ...patch })); setProblem(null) }
  const next = async () => {
    const p = pageProblem(f, page)
    if (p) return setProblem(p)
    if (page < PAGES.length - 1) { setPage(page + 1); window.scrollTo?.(0, 0); return }
    setBusy(true)
    try { await api('/api/intake', { method: 'POST', body: JSON.stringify(toBody(f)) }); toast('Saved. Your trainer can see it now.'); nav('/settings') }
    catch (e) { setProblem(e.message || 'Could not save') } finally { setBusy(false) }
  }

  return <div className="narrow">
    <div className="hdr"><h1>{PAGES[page]}</h1><div className="muted small">Step {page + 1} of {PAGES.length}</div></div>

    {page === 0 && <>
      <Section title="Date of birth" footer="You need to be 18 or over.">
        <div className="lrow"><TextField type="date" value={f.dob} onChange={e => set({ dob: e.target.value })} aria-label="Date of birth" /></div>
      </Section>
      <Pick title="Sex (optional)" options={[['male', 'Male'], ['female', 'Female']]} value={f.sex} onChange={v => set({ sex: f.sex === v ? '' : v })} />
      <Section title="Height and weight">
        <Row title="Height (cm)"><NumberField value={f.heightCm} onChange={v => set({ heightCm: v })} /></Row>
        <Row title="Weight (kg)"><NumberField value={f.weightKg} onChange={v => set({ weightKg: v })} /></Row>
      </Section>
    </>}

    {page === 1 && <>
      <Pick title="Your goal" options={GOALS} value={f.goal} onChange={v => set({ goal: v })} />
      <Section title="A target (optional)" footer="How much to gain or lose, and in how many weeks.">
        <Row title="Kilograms"><NumberField value={f.targetKg} nullable onChange={v => set({ targetKg: v ?? '' })} /></Row>
        <Row title="Weeks"><NumberField value={f.targetWeeks} nullable decimal={false} onChange={v => set({ targetWeeks: v ?? '' })} /></Row>
      </Section>
      <Section title="Days a week you can train" footer={daysNote(f.days)}>
        <div className="lrow"><Stepper value={f.days} min={1} max={6} step={1} decimal={false} onChange={v => set({ days: v })} ariaLabel="Days a week" /></div>
      </Section>
      <Section title="Session length (minutes)">
        <div className="lrow"><Segmented options={MINUTES.map(m => ({ value: m, label: String(m) }))} value={f.minutes} onChange={v => set({ minutes: v })} /></div>
      </Section>
      <Pick title="Where you train" options={GYMS} value={f.gym} onChange={v => set({ gym: v })} />
      <Pick title="Your experience" options={EXPERIENCE} value={f.experience} onChange={v => set({ experience: v })} />
      <Pick title="Your job" options={JOBS} value={f.job} onChange={v => set({ job: v })} />
    </>}

    {page === 2 && <>
      <Ticks title="Any injuries?" footer="Exercises that load these areas are kept out of your plan." options={INJURIES} values={f.injuries} onChange={v => set({ injuries: v })} />
      <Ticks title="Any allergies or intolerances?" footer="Foods with these are kept out of your meals." options={ALLERGIES} values={f.allergies} onChange={v => set({ allergies: v })} />
      <Ticks title="Do any of these apply to you?" options={SAFETY} values={f.safety} onChange={v => set({ safety: v })} />
      {needsDoctor(f) && <div className="card"><div className="small">Please see a doctor before you start, and tell your trainer. Fitrix does not give medical advice.</div></div>}
      <Section title="Anything your trainer should know? (only your trainer reads this)">
        <div className="lrow"><TextArea value={f.safetyDetails} onChange={e => set({ safetyDetails: e.target.value })} maxLength={500} rows={3} aria-label="Details for your trainer" /></div>
      </Section>
    </>}

    {page === 3 && <>
      <Pick title="How you eat" options={DIETS} value={f.diet} onChange={v => set({ diet: v })} />
      <Section title="Meals a day">
        <div className="lrow"><Stepper value={f.meals} min={2} max={6} step={1} decimal={false} onChange={v => set({ meals: v })} ariaLabel="Meals a day" /></div>
      </Section>
      <Section title="Foods you dislike (only your trainer reads this)">
        <div className="lrow"><TextArea value={f.dislikes} onChange={e => set({ dislikes: e.target.value })} maxLength={300} rows={2} aria-label="Foods you dislike" /></div>
      </Section>
    </>}

    {page === 4 && <>
      <Section title="Anything else? (only your trainer reads this)">
        <div className="lrow"><TextArea value={f.anythingElse} onChange={e => set({ anythingElse: e.target.value })} maxLength={1000} rows={3} aria-label="Anything else" /></div>
      </Section>
      <Section title="Please agree" footer="You can change your mind later from Settings.">
        <Row title="My trainer can see these answers" onClick={() => set({ trainer: !f.trainer })}><Check checked={f.trainer} onChange={v => set({ trainer: v })} label="My trainer can see these answers" /></Row>
        <Row title="I am 18 or over" onClick={() => set({ adult: !f.adult })}><Check checked={f.adult} onChange={v => set({ adult: v })} label="I am 18 or over" /></Row>
        {aiOn && <Row title="An AI service may draft a plan from my ticked answers (no name, no free text)" onClick={() => set({ ai: !f.ai })}><Check checked={f.ai} onChange={v => set({ ai: v })} label="An AI service may draft a plan from my ticked answers" /></Row>}
      </Section>
    </>}

    {problem && <div className="card" role="alert"><div className="small">{problem}</div></div>}
    <div className="row" style={{ gap: 8, marginTop: 12 }}>
      {page > 0 && <Button onClick={() => { setPage(page - 1); setProblem(null) }}>Back</Button>}
      <Button variant="primary" disabled={busy} onClick={next}>{page === PAGES.length - 1 ? 'Save' : 'Next'}</Button>
    </div>
  </div>
}
