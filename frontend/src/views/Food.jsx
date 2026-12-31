// Food: one flat list of what was eaten, opened from the number on Today. Everything is kept on the
// person's Fitrix server (api/diary.js). The word at the top right picks another day. The colours stay
// calm whether a number is under or over: a target is a guide, not a test. English only.
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { api } from '../lib/api.js'
import { todayISO, fmtDate } from '../lib/format.js'
import { slotFor, amountText, kcalText, waterText, shiftDay } from '../lib/food-diary.js'
import { useFoodDay } from '../lib/use-food-day.js'
import { foodAddSheet, EntrySheet, TargetsSheet } from '../components/FoodSheets.jsx'
import { isOn } from '../lib/modules.js'
import { coachAvailable } from '../lib/coach.js'

export const GLASS = 250

export default function Food() {
  const user = useStore(s => s.user)
  const nav = useNavigate()
  const coach = useStore(s => isOn(s.S, 'coach') && !!s.user && coachAvailable(s.config, s.user))
  const openSheet = useUI(s => s.openSheet)
  const toast = useUI(s => s.toast)
  const today = todayISO()
  const [date, setDate] = useState(today)
  const { d, err, note, busy, load, water } = useFoodDay(date)
  const [foods, setFoods] = useState(null)
  const [adding, setAdding] = useState(false)
  useEffect(() => { if (user) api('/api/foods/status').then(setFoods).catch(() => {}) }, [user?.id])

  const back = <button type="button" className="calm-corner" data-back="/home" onClick={() => nav('/home')}>Back</button>
  if (!user) return <div className="calm"><div className="calm-top">{back}</div>
    <p className="calm-note">The food diary is kept on your Fitrix server. Sign in to your server to use it.</p></div>

  const importFoods = async () => {
    setAdding(true)
    try { const r = await api('/api/admin/foods/import', { method: 'POST', body: '{}' }); toast(r.count + ' foods added'); setFoods(await api('/api/foods/status')) }
    catch (e) { toast(e.message || 'Could not import') } finally { setAdding(false) }
  }
  const glass = async () => { if (await water(GLASS)) toast('One glass added', { action: 'Undo', onAction: () => water(-GLASS) }) }
  const goal = d?.targets || {}
  const day = date === today ? 'Today' : date === shiftDay(today, -1) ? 'Yesterday' : fmtDate(date, true)

  return <div className="calm">
    <div className="calm-top">{back}
      <label className="calm-day"><span>{day}</span>
        <input type="date" aria-label={'Day shown: ' + day + '. Pick another day'} value={date} max={today}
          onClick={e => { try { e.currentTarget.showPicker?.() } catch { /* the field opens by itself */ } }}
          onChange={e => { const v = e.target.value; if (v && v <= today) setDate(v) }} /></label></div>

    {err && <div role="alert"><p className="calm-note">{err}</p><button type="button" className="calm-link" onClick={() => load()}>Try again</button></div>}
    {!err && <h1 className="calm-big">{d ? kcalText(d.totals?.kcal || 0) + ' eaten' : '\u00a0'}</h1>}
    {d && <button type="button" className="calm-link quiet" onClick={() => openSheet(close => <TargetsSheet current={d.targetsFrom ? goal : null} from={d.targetsFrom} done={() => load()} close={close} workOut={() => nav('/setup')} />)}>
      {goal.kcal ? 'of ' + kcalText(goal.kcal) : 'Set your targets'}</button>}
    <button type="button" className="calm-link quiet" onClick={() => nav('/diet')}>My diet</button>
    {note && <p className="calm-note" role="status">{note}</p>}

    <ul className="calm-list">
      {(d?.food || []).map(e => <li key={e.id}><button type="button" className="calm-row" aria-label={[e.name, amountText(e), kcalText(e.kcal) + ' calories', e.waiting ? 'waiting to be sent' : ''].filter(Boolean).join(', ')}
        onClick={() => openSheet(close => <EntrySheet entry={e} date={date} done={() => load()} close={close} />)}><span>{e.name}</span><span>{kcalText(e.kcal)}</span></button></li>)}
      {d && <li className="calm-row last"><span>Water, {waterText(d.water)}</span><button type="button" className="calm-link" disabled={busy} onClick={glass}>+ glass</button></li>}
    </ul>

    {foods && !foods.imported && user.admin && <button type="button" className="calm-link" disabled={adding} onClick={importFoods}>Add the Indian food list</button>}
    {foods?.imported && <p className="calm-small">Food values: {foods.credit}. Not medical advice.</p>}
    <div className="calm-foot"><button type="button" className="calm-do" disabled={!d} onClick={() => foodAddSheet({ date, slot: date === today ? slotFor(new Date().getHours()) : 'lunch', done: () => load(), tell: coach ? () => nav('/coach/meal' + (date === today ? '' : '?d=' + date)) : null })}>Add food</button></div>
  </div>
}
