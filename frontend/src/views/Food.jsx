// Food: what was eaten today against the targets, water and habits (api/diary.js). Everything is
// kept on the person's Fitrix server, so the tab shows only when signed in to one. The colours stay
// calm whether a number is under or over: a target is a guide, not a test. English only.
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { flush, keepDay, keptDay, log, noAnswer, waiting, withWaiting } from '../lib/food-queue.js'
import { api } from '../lib/api.js'
import { todayISO, fmtDate } from '../lib/format.js'
import { SLOTS, slotFor, slotTotals, amountText, progress, kcalText, gText, waterText, shiftDay } from '../lib/food-diary.js'
import { foodAddSheet, EntrySheet, HabitsSheet, TargetsSheet, ourFoodsSheet } from '../components/FoodSheets.jsx'
import Icon from '../components/Icon.jsx'
import { Button, Check } from '../components/ui.jsx'

const post = (url, body) => api(url, { method: 'POST', body: JSON.stringify(body) })

function Bar({ label, value, target, unit }) {
  const p = progress(value, target)
  return <div className="food-bar" style={{ marginTop: 8 }}>
    <div className="row between small"><span>{label}</span>
      <span className="muted">{unit === 'kcal' ? kcalText(value) : gText(value)}{target ? ' / ' + (unit === 'kcal' ? kcalText(target) : target) : ''} {unit}</span></div>
    <div style={{ height: 6, borderRadius: 3, background: 'var(--surface-3)', marginTop: 4, overflow: 'hidden' }}>
      <div style={{ width: p.pct + '%', height: '100%', background: 'var(--teal)', borderRadius: 3 }} />
    </div>
  </div>
}

export default function Food() {
  const user = useStore(s => s.user)
  const nav = useNavigate()
  const openSheet = useUI(s => s.openSheet)
  const toast = useUI(s => s.toast)
  const today = todayISO()
  const [date, setDate] = useState(today)
  const [got, setGot] = useState(null)          // { date, d }: a day is only ever shown under its own title
  const [away, setAway] = useState(false)       // the server did not answer: this day is from the phone
  const want = useRef(date); want.current = date
  const d = got?.date === date ? withWaiting(got.d, waiting(user?.id), date) : null
  const [err, setErr] = useState(null)
  const [foods, setFoods] = useState(null)
  const [busy, setBusy] = useState(false)

  const load = async (day = date) => {
    const uid = user.id
    if (waiting(uid).length) for (const x of await flush(uid)) toast('Could not save ' + (x.show?.name || 'something you logged offline') + ': ' + x.message)
    try {
      const r = await api('/api/diary/day?date=' + day)
      keepDay(uid, day, r)
      if (want.current === day) { setGot({ date: day, d: r }); setErr(null); setAway(false) }
    } catch (e) {
      if (want.current !== day) return
      if (!noAnswer(e) || e.data?.code) return setErr(e.message || 'Could not load')
      setGot({ date: day, d: keptDay(uid, day) }); setErr(null); setAway(true)
    }
  }
  const patch = (day, x) => setGot(g => (g?.date === day ? { ...g, d: { ...g.d, ...x } } : g))
  useEffect(() => { if (user) load(date) }, [user?.id, date])
  useEffect(() => {
    if (!user || !away) return
    const again = () => load(want.current)
    window.addEventListener('online', again)
    return () => window.removeEventListener('online', again)
  }, [user?.id, away])
  useEffect(() => { if (user) api('/api/foods/status').then(setFoods).catch(() => {}) }, [user?.id])

  if (!user) return <div className="narrow"><div className="hdr"><h1>Food</h1></div>
    <div className="card"><div className="muted">The food diary is kept on your Fitrix server. Sign in to your server to use it.</div></div></div>

  const add = slot => foodAddSheet({ date, slot: slot || (date === today ? slotFor(new Date().getHours()) : 'lunch'), done: () => load() })
  const water = async ml => {
    if (busy) return
    setBusy(true)
    try { const r = await log(user.id, '/api/diary/water', { date, ml }); if (r.waiting) setAway(true); else if (r.water == null) load(); else patch(date, { water: r.water }) }
    catch (e) { toast(e.message || 'Could not save') } finally { setBusy(false) }
  }
  const habit = async (id, done) => {
    try { const r = await log(user.id, '/api/diary/habit', { date, id, done }); if (r.waiting) setAway(true); else if (!r.habits) load(); else patch(date, { habits: r.habits }) }
    catch (e) { toast(e.message || 'Could not save') }
  }
  const importFoods = async () => {
    setBusy(true)
    try { const r = await post('/api/admin/foods/import', {}); toast(r.count + ' foods added'); setFoods(await api('/api/foods/status')) }
    catch (e) { toast(e.message || 'Could not import') } finally { setBusy(false) }
  }

  const tg = d?.targets || {}
  const tot = d?.totals || { kcal: 0, p: 0, c: 0, f: 0 }
  const kcal = progress(tot.kcal, tg.kcal)

  return <div className="narrow food-page">
    <div className="hdr">
      <button className="iconbtn" aria-label="Day before" onClick={() => setDate(shiftDay(date, -1))}><Icon name="chevronLeft" /></button>
      <div style={{ flex: 1, textAlign: 'center' }}><h1 style={{ margin: 0 }}>{date === today ? 'Today' : date === shiftDay(today, -1) ? 'Yesterday' : fmtDate(date, true)}</h1>
        <div className="sub">Food</div></div>
      <button className="iconbtn" aria-label="Day after" disabled={date >= today} onClick={() => setDate(shiftDay(date, 1))}><Icon name="chevronRight" /></button>
    </div>

    {err && <div className="card" role="alert"><div className="row between"><span>{err}</span><Button size="sm" icon="reset" onClick={() => load()}>Try again</Button></div></div>}

    {away && <div className="card" role="status"><div className="row between"><span className="small">No connection to your server. What you add is kept on this phone and sent later.{got?.d?.partial ? ' What you logged before for this day shows again then.' : ''}</span><Button size="sm" icon="reset" onClick={() => load()}>Try again</Button></div></div>}

    {d && <div className="card food-summary">
      <div className="row between">
        <div><div className="big">{kcalText(tot.kcal)} <span className="muted" style={{ fontSize: 'var(--fs-callout)' }}>kcal</span></div>
          <div className="muted small">{tg.kcal ? (kcal.over ? kcalText(-kcal.left) + ' over your ' + kcalText(tg.kcal) : kcalText(kcal.left) + ' left of ' + kcalText(tg.kcal)) : 'No calorie target yet'}</div></div>
        <Button size="sm" variant="ghost" onClick={() => openSheet(close => <TargetsSheet current={d.targetsFrom ? tg : null} from={d.targetsFrom} done={() => load()} close={close} />)}>{d.targetsFrom ? 'Targets' : 'Set targets'}</Button>
      </div>
      {tg.kcal ? <Bar label="Calories" value={tot.kcal} target={tg.kcal} unit="kcal" /> : null}
      <Bar label="Protein" value={tot.p} target={tg.p} unit="g" />
      <Bar label="Carbs" value={tot.c} target={tg.c} unit="g" />
      <Bar label="Fat" value={tot.f} target={tg.f} unit="g" />
      {d.targetsFrom === 'plan' && <div className="muted small" style={{ marginTop: 8 }}>Targets from {d.planBy ? d.planBy + "'s" : 'your trainer\'s'} plan.</div>}
    </div>}

    {d && SLOTS.map(s => {
      const { list, kcal: k } = slotTotals(d.food, s.id)
      return <div key={s.id} className="card food-slot" data-slot={s.id}>
        <div className="row between"><h2 style={{ margin: 0 }}>{s.label}</h2>
          <span className="muted small">{k ? kcalText(k) + ' kcal' : ''}</span></div>
        {list.map(e => <button key={e.id} type="button" className="food-entry" onClick={() => openSheet(close => <EntrySheet entry={e} date={date} done={() => load()} close={close} />)}
          style={{ display: 'flex', width: '100%', gap: 10, textAlign: 'start', background: 'none', border: 0, borderTop: '1px solid var(--sep)', padding: '9px 2px', font: 'inherit', color: 'inherit', cursor: 'pointer' }}>
          <span style={{ flex: 1, minWidth: 0 }}><span style={{ display: 'block' }}>{e.name}</span>
            <span className="muted small">{amountText(e) || (e.src === 'quick' ? 'Quick add' : '')}{e.waiting ? ' · waiting to be sent' : ''}</span></span>
          <span className="muted small">{kcalText(e.kcal)} kcal</span>
        </button>)}
        <div style={{ marginTop: 6 }}><Button size="sm" variant="ghost" icon="plus" onClick={() => add(s.id)}>Add</Button></div>
      </div>
    })}

    {d && <div className="card food-water">
      <div className="row between"><h2 style={{ margin: 0 }}>Water</h2><span className="muted small">{waterText(d.water)} of {waterText(tg.water || 2500)}</span></div>
      <div style={{ height: 6, borderRadius: 3, background: 'var(--surface-3)', margin: '8px 0', overflow: 'hidden' }}>
        <div style={{ width: progress(d.water, tg.water || 2500).pct + '%', height: '100%', background: 'var(--blue)', borderRadius: 3 }} /></div>
      <div style={{ display: 'flex', gap: 8 }}>
        <Button size="sm" disabled={busy} onClick={() => water(250)}>+ 250 ml</Button>
        <Button size="sm" disabled={busy} onClick={() => water(500)}>+ 500 ml</Button>
        <Button size="sm" variant="ghost" disabled={busy || !d.water} onClick={() => water(-250)}>Undo 250</Button>
      </div>
    </div>}

    {d && <div className="card food-habits">
      <div className="row between"><h2 style={{ margin: 0 }}>Habits</h2>
        <Button size="sm" variant="ghost" onClick={() => openSheet(close => <HabitsSheet habits={d.habitList || []} done={() => load()} close={close} />)}>{d.habitList?.length ? 'Edit' : 'Add habits'}</Button></div>
      {!d.habitList?.length && <div className="muted small" style={{ marginTop: 6 }}>Pick a few small things, like 10k steps or no sugary drinks.</div>}
      {(d.habitList || []).map(h => <div key={h.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '6px 2px' }}>
        <Check checked={!!d.habits?.[h.id]} onChange={v => habit(h.id, v)} label={h.name} />
        <span onClick={() => habit(h.id, !d.habits?.[h.id])} style={{ cursor: 'pointer', flex: 1 }}>{h.name}</span></div>)}
    </div>}

    <div className="card">
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <Button size="sm" icon="list" onClick={() => ourFoodsSheet()}>Our foods & recipes</Button>
        <Button size="sm" icon="calendar" onClick={() => nav('/week')}>This week</Button>
      </div>
      {foods && !foods.imported && <div className="muted small" style={{ marginTop: 10 }}>
        The Indian food list (about 1,200 dishes and ingredients) is not on this server yet.
        {user.admin && <><div style={{ height: 8 }} /><Button size="sm" variant="primary" disabled={busy} onClick={importFoods}>Add the food list</Button>
          <div style={{ marginTop: 6 }}>Downloads the Indian Nutrient Databank onto your server, for your own private use.</div></>}
      </div>}
      {foods?.imported && <div className="muted small" style={{ marginTop: 10 }}>Food values: {foods.credit}. Not medical advice.</div>}
    </div>
  </div>
}
