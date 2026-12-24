// This week: workouts, weight (weekly average against the week before), the food diary's averages,
// water, habits %, a short check-in, and the partner's week if there is a partner (api/diary.js,
// api/week-core.js, api/partner.js). Neutral colours throughout. English only.
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { api } from '../lib/api.js'
import { todayISO, fmtDate } from '../lib/format.js'
import { kcalText, waterText, shiftDay } from '../lib/food-diary.js'
import { mondayOf } from '../../../api/week-core.js'
import Icon from '../components/Icon.jsx'
import { isOn } from '../lib/modules.js'
import { Button, TextArea } from '../components/ui.jsx'

// The owner's weekly Health Connect averages (api/diary.js saveHealthWeeks): [label, value, days].
export function healthLines(h) {
  const out = []
  const d = h?.days || {}
  if (h?.steps != null) out.push(['Steps a day', h.steps.toLocaleString('en-GB'), d.steps])
  if (h?.sleep != null) out.push(['Sleep a night', `${Math.floor(h.sleep / 60)}h ${String(h.sleep % 60).padStart(2, '0')}m`, d.sleep])
  if (h?.rhr != null) out.push(['Resting heart rate', `${h.rhrEst ? '~' : ''}${h.rhr} bpm`, d.rhr])
  if (h?.cal != null) out.push(['Active calories a day', `${h.cal} kcal`, d.cal])
  if (h?.dist != null) out.push(['Distance a day', `${(h.dist / 1000).toFixed(1)} km`, d.dist])
  if (h?.ex != null) out.push(['Workouts in other apps', `${h.exN ? h.exN + ' \u00b7 ' : ''}${h.ex} min`, d.ex])
  if (h?.spo2 != null) out.push(['Blood oxygen', `${h.spo2}%`, d.spo2])
  return out
}

const post = (url, body) => api(url, { method: 'POST', body: JSON.stringify(body) })
const SCALE = [1, 2, 3, 4, 5].map(n => ({ value: n, label: String(n) }))

// 1 to 5, nothing picked until tapped (a segmented control would look as if 1 were chosen). A
// second tap on the same number clears it.
function Scale({ value, onChange, label }) {
  return <div role="group" aria-label={label} style={{ display: 'flex', gap: 6 }}>
    {SCALE.map(o => <Button key={o.value} size="sm" variant={value === o.value ? 'primary' : 'plain'} aria-pressed={value === o.value}
      onClick={() => onChange(value === o.value ? null : o.value)} style={{ flex: 1 }}>{o.label}</Button>)}
  </div>
}

export function Stat({ label, value, sub }) {
  return <div className="week-stat" style={{ flex: '1 1 45%', minWidth: 130, padding: '8px 2px' }}>
    <div className="muted small">{label}</div>
    <div style={{ fontWeight: 700, fontSize: 'var(--fs-title3, 20px)' }}>{value}</div>
    {sub && <div className="muted small">{sub}</div>}
  </div>
}

const weightText = (w, unit) => {
  if (!w || w.avg == null) return { value: '–', sub: 'no weigh-in this week' }
  const k = unit === 'lb' ? 2.20462 : 1
  const v = Math.round(w.avg * k * 10) / 10
  const ch = w.change == null ? null : Math.round(w.change * k * 10) / 10
  return { value: v + ' ' + unit, sub: ch == null ? w.weighIns + (w.weighIns === 1 ? ' weigh-in' : ' weigh-ins') : (ch > 0 ? '+' : '') + ch + ' ' + unit + ' on last week' }
}

/** The numbers of one week, for me or for a partner. */
export function WeekStats({ w, unit, targets }) {
  const wt = weightText(w.weight, unit)
  return <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0 12px' }}>
    <Stat label="Workouts" value={w.workouts} />
    {w.weight !== null && <Stat label="Weight (average)" value={wt.value} sub={wt.sub} />}
    <Stat label="Food logged" value={w.daysLogged + ' of 7 days'} />
    {w.kcalAvg != null && <Stat label="Calories (average)" value={kcalText(w.kcalAvg)} sub={targets?.kcal ? 'target ' + kcalText(targets.kcal) : 'on the days logged'} />}
    {w.proteinAvg != null && <Stat label="Protein (average)" value={w.proteinAvg + ' g'} sub={targets?.p ? 'target ' + targets.p + ' g' : null} />}
    {w.waterAvg != null && <Stat label="Water (average)" value={waterText(w.waterAvg)} />}
    {w.habitsPct != null && <Stat label="Habits" value={w.habitsPct + '%'} sub="of the week's ticks" />}
  </div>
}

export default function Week() {
  const user = useStore(s => s.user)
  const unit = useStore(s => (s.S.unit === 'lb' ? 'lb' : 'kg'))
  const coachOn = useStore(s => isOn(s.S, 'coach'))
  const nav = useNavigate()
  const toast = useUI(s => s.toast)
  const thisMonday = mondayOf(todayISO())
  const [monday, setMonday] = useState(thisMonday)
  const [w, setW] = useState(null)
  const [err, setErr] = useState(null)
  const [ck, setCk] = useState({ energy: null, sleep: null, hunger: null, note: '' })
  const [partner, setPartner] = useState(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!user) return
    // Another week was opened before this one answered: its numbers belong under its own title.
    let on = true
    setW(null); setErr(null)
    api('/api/diary/week?monday=' + monday).then(r => {
      if (!on) return
      setW(r); setErr(null)
      setCk({ energy: r.checkin?.energy ?? null, sleep: r.checkin?.sleep ?? null, hunger: r.checkin?.hunger ?? null, note: r.checkin?.note || '' })
    }).catch(e => { if (on) setErr(e.message || 'Could not load') })
    return () => { on = false }
  }, [user?.id, monday])
  useEffect(() => { if (user) api('/api/partner').then(setPartner).catch(() => {}) }, [user?.id])

  if (!user) return <div className="narrow"><div className="hdr"><h1>This week</h1></div>
    <div className="card"><div className="muted">The weekly summary is kept on your Fitrix server. Sign in to your server to use it.</div></div></div>

  const save = async () => {
    setBusy(true)
    try { await post('/api/diary/checkin', { monday, ...ck }); toast('Check-in saved') }
    catch (e) { toast(e.message || 'Could not save') } finally { setBusy(false) }
  }
  const p = partner?.partner
  const pw = p ? (monday === thisMonday ? p.thisWeek : monday === shiftDay(thisMonday, -7) ? p.lastWeek : null) : null

  return <div className="narrow week-page">
    <div className="hdr">
      <button className="iconbtn" aria-label="Week before" onClick={() => setMonday(shiftDay(monday, -7))}><Icon name="chevronLeft" /></button>
      <div style={{ flex: 1, textAlign: 'center' }}><h1 style={{ margin: 0 }}>{monday === thisMonday ? 'This week' : monday === shiftDay(thisMonday, -7) ? 'Last week' : 'Week of ' + fmtDate(monday, true)}</h1>
        <div className="sub">{fmtDate(monday, true)} to {fmtDate(shiftDay(monday, 6), true)}</div></div>
      <button className="iconbtn" aria-label="Week after" disabled={monday >= thisMonday} onClick={() => setMonday(shiftDay(monday, 7))}><Icon name="chevronRight" /></button>
    </div>
    {err && <div className="card" role="alert">{err}</div>}
    {w && <div className="card"><WeekStats w={w} unit={unit} targets={w.targets} />
      <div style={{ marginTop: 6 }}><Button size="sm" className="calm-flush" variant="ghost" icon="flame" onClick={() => nav('/food')}>Food diary</Button></div></div>}

    {w?.health && <div className="card week-health">
      <h2 style={{ marginTop: 0 }}>From your band</h2>
      <div className="muted small" style={{ marginBottom: 8 }}>Weekly averages through Health Connect (Mi Fitness and others).</div>
      {healthLines(w.health).map(([label, value, days]) => <div key={label} className="row-line" style={{ display: 'flex', justifyContent: 'space-between', margin: '4px 0' }}>
        <span>{label}</span><span><b>{value}</b> <span className="muted small">{days === 7 ? '' : `(${days} of 7 days)`}</span></span></div>)}
    </div>}

    {coachOn && monday === thisMonday && <div className="card week-coach">
      <h2 style={{ marginTop: 0 }}>Talk to Coach</h2>
      <div className="muted small" style={{ marginBottom: 8 }}>Go through your week together, by voice or typing. Nothing changes until you tap Apply.</div>
      <Button variant="primary" icon="sparkles" onClick={() => nav('/coach/checkin')}>Start</Button>
    </div>}

    {w && <div className="card week-checkin">
      <h2 style={{ marginTop: 0 }}>Check-in</h2>
      <div className="muted small" style={{ marginBottom: 8 }}>How the week felt, 1 (low) to 5 (high).</div>
      {[['energy', 'Energy'], ['sleep', 'Sleep'], ['hunger', 'Hunger']].map(([k, label]) => <div key={k} style={{ marginBottom: 10 }}>
        <div className="small" style={{ marginBottom: 4 }}>{label}</div>
        <Scale value={ck[k]} label={label} onChange={v => setCk({ ...ck, [k]: v })} /></div>)}
      <TextArea value={ck.note} onChange={e => setCk({ ...ck, note: e.target.value })} placeholder="Anything worth remembering: a wedding, a cold, a new job…" maxLength={600} rows={3} />
      <div style={{ height: 10 }} />
      <Button variant="primary" disabled={busy} onClick={save}>Save check-in</Button>
    </div>}

    {pw && <div className="card week-partner">
      <h2 style={{ marginTop: 0 }}>{p.name}'s week</h2>
      <WeekStats w={pw} unit={unit} />
      {!pw.weightShared && <div className="muted small">{p.name} keeps their weight private.</div>}
    </div>}
    {partner && !p && <div className="muted small" style={{ margin: '4px 6px' }}>Link a partner in You to see each other's week.</div>}
  </div>
}
