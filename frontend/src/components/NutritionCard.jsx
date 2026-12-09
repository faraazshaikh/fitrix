import { useEffect, useState } from 'react'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { api } from '../lib/api.js'
import { todayISO } from '../lib/format.js'
import { targetLine } from '../lib/nutrition-form.js'
import CardHead from './CardHead.jsx'
import Icon from './Icon.jsx'
import { Button } from './ui.jsx'

// The nutrition plan a trainer gave this profile (api/nutrition.js), on the Plan tab: today's meals
// with a tick on each, and the daily targets. Nothing shows without a plan, and a profile without a
// server (guest, or a phone that is not paired) never asks. English-only for now, like the intake.
// The ticks live on the server, not in the profile's own state, so the trainer can see them.

const post = (url, body) => api(url, { method: 'POST', body: JSON.stringify(body) })

export default function NutritionCard() {
  const user = useStore(s => s.user)
  const toast = useUI(s => s.toast)
  const [d, setD] = useState(null)   // { plan, ticks } as the server last said
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!user) { setD(null); return }
    let live = true
    api('/api/nutrition').then(r => { if (live) setD(r) }).catch(() => {})
    return () => { live = false }
  }, [user?.id])

  if (!d || !d.plan) return null
  const plan = d.plan
  const day = todayISO()
  const eaten = new Set((d.ticks || {})[day] || [])

  // One request per change, in turn. The card shows the answer, so a refused tick never looks ticked.
  const tick = async (mealIds, value) => {
    if (busy) return
    setBusy(true)
    try {
      let last = null
      for (const mealId of mealIds) last = await post('/api/nutrition/tick', { date: day, mealId, eaten: value })
      if (last) setD(x => ({ ...x, ticks: last.ticks, statuses: last.statuses || x.statuses }))
    } catch (e) { toast(e.message || 'Could not save that') }
    finally { setBusy(false) }
  }
  const statuses = (d.statuses || {})[day] || {}
  // Swapped (ate something else) or skipped: one tap again clears it.
  const mark = async (mealId, status) => {
    if (busy) return
    setBusy(true)
    try {
      const r = await post('/api/nutrition/tick', { date: day, mealId, status: statuses[mealId] === status ? null : status })
      setD(x => ({ ...x, ticks: r.ticks, statuses: r.statuses }))
    } catch (e) { toast(e.message || 'Could not save that') }
    finally { setBusy(false) }
  }
  const missing = plan.meals.filter(m => !eaten.has(m.id) && !statuses[m.id]).map(m => m.id)

  return <div className="card nutrition-card">
    <CardHead icon="flame" tint="var(--green)" title="Nutrition" sub={'From ' + plan.by + ' · ' + eaten.size + ' of ' + plan.meals.length + ' meals today'} />
    <div className="small" style={{ fontWeight: 600, marginTop: 4 }}>{targetLine(plan.targets)}</div>
    {plan.note && <div className="muted small" style={{ marginTop: 6 }}>{plan.note}</div>}
    <div className="list" style={{ gap: 0, marginTop: 8 }}>
      {plan.meals.map(m => {
        const on = eaten.has(m.id)
        const st = statuses[m.id]
        return <div key={m.id} className="nutrition-meal-row"><button type="button" className="nutrition-meal" aria-pressed={on} disabled={busy} onClick={() => tick([m.id], !on)}
          style={{ display: 'flex', gap: 10, alignItems: 'flex-start', textAlign: 'start', width: '100%', background: 'none', border: 0, borderTop: '1px solid var(--sep)', padding: '10px 2px', font: 'inherit', color: 'inherit', cursor: 'pointer' }}>
          <span aria-hidden="true" style={{ marginTop: 2, color: on ? 'var(--green)' : 'var(--label-3)' }}>{on ? <Icon name="checkCircle" /> : <span style={{ display: 'block', width: '1.1em', height: '1.1em', boxSizing: 'border-box', border: '2px solid currentColor', borderRadius: '50%' }} />}</span>
          <span style={{ flex: 1 }}>
            <span style={{ fontWeight: 600, textDecoration: on ? 'line-through' : 'none' }}>{m.time ? m.time + ' · ' : ''}{m.name}{m.kcal != null ? ' · ' + m.kcal + ' kcal' : ''}</span>
            <span className="muted small" style={{ display: 'block' }}>{m.items.join(', ')}{st ? ' · ' + (st === 'swap' ? 'swapped' : 'skipped') : ''}</span>
          </span>
        </button>
        {!on && <div style={{ display: 'flex', gap: 6, margin: '0 0 8px 30px' }}>
          <Button size="sm" variant={st === 'swap' ? 'primary' : 'ghost'} disabled={busy} aria-pressed={st === 'swap'} onClick={() => mark(m.id, 'swap')}>Swapped</Button>
          <Button size="sm" variant={st === 'skip' ? 'primary' : 'ghost'} disabled={busy} aria-pressed={st === 'skip'} onClick={() => mark(m.id, 'skip')}>Skipped</Button>
        </div>}
        </div>
      })}
    </div>
    {missing.length > 0 && <div style={{ marginTop: 8 }}><Button size="sm" variant="ghost" disabled={busy} onClick={() => tick(missing, true)}>Mark all eaten</Button></div>}
    <div className="muted small" style={{ marginTop: 8 }}>A coach's plan, not medical advice.</div>
  </div>
}
