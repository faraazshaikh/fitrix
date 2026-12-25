// My diet: what someone eats on a normal day, and under it what to cut and what to add for their goal. The
// advice is worked out on their own server (api/diet.js), again after every change and whenever the target
// moves. Nothing changes until they tap. English only.
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { api } from '../lib/api.js'
import { amountText, kcalText, slotFor, SLOTS } from '../lib/food-diary.js'
import { verdict } from '../lib/diet.js'
import { dietAddSheet } from '../components/FoodSheets.jsx'
import { Button, Stepper } from '../components/ui.jsx'

const post = (path, body) => api(path, { method: 'POST', body: JSON.stringify(body) })
const AWAY = 'Your Fitrix server could not be reached.'

function ItemSheet({ item, change, remove, close }) {
  const [qty, setQty] = useState(item.qty)
  const weight = item.unit === 'g' || item.unit === 'ml', step = weight ? 10 : 0.5
  return <>
    <h3>{item.name}</h3>
    <div style={{ display: 'flex', justifyContent: 'center', margin: '18px 0' }}>
      <Stepper value={qty} step={step} min={step} max={weight ? 5000 : 100} onChange={setQty} ariaLabel="Amount" unit={weight ? item.unit : item.unitName || item.unit} /></div>
    <Button variant="primary" onClick={() => { close(); if (qty !== item.qty) change([{ id: item.id, qty }]) }}>Save</Button>
    <div style={{ height: 8 }} />
    <Button variant="ghost" icon="trash" onClick={() => { close(); remove(item) }}>Remove</Button>
  </>
}

export default function Diet() {
  const nav = useNavigate()
  const user = useStore(s => s.user)
  const toast = useUI(s => s.toast)
  const openSheet = useUI(s => s.openSheet)
  const [d, setD] = useState(null)
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const load = () => { setErr(null); return api('/api/diet').then(setD).catch(e => setErr(e.data?.code ? e.message : AWAY)) }
  useEffect(() => { if (user) load() }, [user?.id])

  const back = <div className="calm-top"><button type="button" className="calm-corner" data-back="/food" onClick={() => nav('/food')}>Back</button></div>
  if (!user) return <div className="calm diet">{back}<p className="calm-note">Your diet is kept on your Fitrix server. Sign in to your server to use it.</p></div>
  const send = async (path, body) => {
    setBusy(true)
    try { setD(await post(path, body)); return true } catch (e) { toast(e.data?.code ? e.message : AWAY); return false } finally { setBusy(false) }
  }
  const change = async list => {
    const before = list.map(c => ({ id: c.id, qty: d.items.find(i => i.id === c.id)?.qty }))
    if (await send('/api/diet/change', { items: list })) toast('Your diet is changed', { action: 'Undo', onAction: () => send('/api/diet/change', { items: before }) })
  }
  const remove = item => send('/api/diet/remove', { id: item.id })
  const add = slot => dietAddSheet({ slot, done: load })

  const a = d?.advice, items = d?.items || [], v = verdict(a, d?.goal)
  const quiet = a?.state === 'silent'   // no target for a reason of health: no numbers either
  const changes = l => <ul className="diet-changes">{l.map(c => <li key={c.id}><span>{c.text}</span><span>{c.kcal}</span></li>)}</ul>
  return <div className="calm diet">
    {back}
    {err && <div role="alert"><p className="calm-note">{err}</p><button type="button" className="calm-link" onClick={load}>Try again</button></div>}
    {d && <h1 className="calm-big">{items.length && !quiet ? kcalText(a.totals.kcal) + ' a day' : 'My diet'}</h1>}
    {d && !items.length && <p className="calm-note">Add what you eat on a normal day. Fitrix then tells you what to cut and what to add for your goal.</p>}
    {a?.kcal > 0 && <p className="calm-note">of {kcalText(a.kcal)}, with {Math.round(a.totals.p)}{a.p ? ' of ' + Math.round(a.p) : ''} g protein</p>}
    {v.title && <section className="diet-say" aria-live="polite" aria-label="What to change">
      <h2>{v.title}</h2>
      {v.cut.length > 0 && <><h3>Cut</h3>{changes(v.cut)}</>}
      {v.add.length > 0 && <><h3>Add more</h3>{changes(v.add)}</>}
      {v.lines.map(l => <p key={l}>{l}</p>)}
      {v.action === 'apply' && <button type="button" className="calm-link" disabled={busy} onClick={() => change(a.changes.map(c => ({ id: c.id, qty: c.to })))}>Make these changes</button>}
      {v.action === 'setup' && <button type="button" className="calm-link" onClick={() => nav('/setup')}>Set my goal</button>}
    </section>}
    <div className="diet-meals">{SLOTS.map(s => { const l = items.filter(i => i.slot === s.id); return l.length > 0 && <section key={s.id}><h2>{s.label}</h2><ul className="calm-list">
      {l.map(i => <li key={i.id}><button type="button" className="calm-row" disabled={busy} aria-label={[i.name, amountText(i), quiet ? '' : kcalText(i.kcal) + ' calories'].filter(Boolean).join(', ')}
        onClick={() => openSheet(close => <ItemSheet item={i} change={change} remove={remove} close={close} />)}>
        <span>{i.name}<small>{amountText(i)}</small>{i.may?.length > 0 && <small className="food-may">May contain {i.may.join(', ')}</small>}</span><span>{quiet ? '' : kcalText(i.kcal)}</span></button></li>)}</ul></section> })}</div>
    {items.length > 0 && !quiet && <p className="calm-small">When Coach changes your target, this advice changes with it. A guide, not medical advice.</p>}
    <div className="calm-foot"><button type="button" className="calm-do" disabled={!d} onClick={() => add(slotFor(new Date().getHours()))}>Add food</button></div>
  </div>
}
