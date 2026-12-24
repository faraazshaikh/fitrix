// The Food screen's sheets: add a food (search, portion, Quick add), our foods and recipes, habits,
// and targets. Everything is saved on the server (api/diary.js, api/household.js), which works the
// numbers out again; the preview here uses the same maths (api/food-core.js). English only, like
// the rest of the Fitrix additions.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useUI } from '../store/useUI.js'
import { useStore } from '../store/useStore.js'
import { api } from '../lib/api.js'
import { dropWaiting, keepFood, keepRecent, keptFood, keptRecent, log, noAnswer, showFood } from '../lib/food-queue.js'
import { SLOTS, portionOptions, gramsFor, macrosFor, kcalText, gText, SUGGESTED_HABITS } from '../lib/food-diary.js'
import { ACTIVITY_LEVELS } from '../lib/body-calc.js'
import Icon from './Icon.jsx'
import { Button, NumberField, Segmented, SearchField, Stepper, TextField, SelectRow } from './ui.jsx'

const post = (url, body) => api(url, { method: 'POST', body: JSON.stringify(body) })
const toast = msg => useUI.getState().toast(msg)
const uid = () => useStore.getState().user?.id
const KEPT = 'Kept on this phone. It is sent when you are back online.'
const SLOT_OPTIONS = SLOTS.map(s => ({ value: s.id, label: s.label }))

function MacroLine({ m }) {
  return <span className="muted small">{kcalText(m.kcal)} kcal · P {gText(m.p)} · C {gText(m.c)} · F {gText(m.f)}</span>
}

function FoodRow({ f, onPick, note }) {
  return <button type="button" className="food-row" onClick={() => onPick(f)}
    style={{ display: 'flex', width: '100%', gap: 10, alignItems: 'center', textAlign: 'start', background: 'none', border: 0, borderBottom: '1px solid var(--sep)', padding: '10px 2px', font: 'inherit', color: 'inherit', cursor: 'pointer' }}>
    <span style={{ flex: 1, minWidth: 0 }}>
      <span style={{ display: 'block', fontWeight: 600 }}>{f.name}</span>
      <span className="muted small">{note || (Math.round(f.per100?.kcal ?? 0) + ' kcal per 100 g' + (f.serving ? ' · ' + f.serving.unit + ' ' + Math.round(f.serving.g) + ' g' : ''))}{f.src === 'ours' ? ' · ours' : ''}</span>
    </span>
    <Icon name="plusCircle" />
  </button>
}

/** Pick an amount of one food and log it. */
function PortionPicker({ food, date, slot, setSlot, back, done }) {
  const opts = useMemo(() => portionOptions(food), [food])
  const [unit, setUnit] = useState(opts[0].unit)
  const opt = opts.find(o => o.unit === unit) || opts[0]
  const [qty, setQty] = useState(opt.start)
  const [busy, setBusy] = useState(false)
  const g = gramsFor(food, qty, unit)
  const m = g == null ? null : macrosFor(food, g)
  const pickUnit = u => { setUnit(u); setQty((opts.find(o => o.unit === u) || opts[0]).start) }
  const save = async () => {
    if (g == null || busy) return
    setBusy(true)
    try {
      const r = await log(uid(), '/api/diary/food', { date, slot, ref: food.id, qty, unit }, showFood(food, qty, unit))
      toast(r.waiting ? KEPT : 'Added ' + food.name)
      done()
    } catch (e) { toast(e.message || 'Could not save that') } finally { setBusy(false) }
  }
  return <>
    <button type="button" className="btn ghost sm" onClick={back} style={{ marginBottom: 6 }}><Icon name="chevronLeft" /> Search</button>
    <h3 style={{ marginTop: 0 }}>{food.name}</h3>
    {food.kind === 'recipe' && food.ingredients && <div className="muted small" style={{ marginBottom: 8 }}>{food.ingredients.map(i => i.name + ' ' + Math.round(i.g) + ' g').join(', ')}</div>}
    <Segmented options={SLOT_OPTIONS} value={slot} onChange={setSlot} />
    <div style={{ height: 12 }} />
    <SelectRow title="Portion" sheetTitle="Portion" value={unit} onChange={pickUnit} options={opts.map(o => ({ value: o.unit, label: o.label }))} />
    <div style={{ display: 'flex', justifyContent: 'center', margin: '12px 0' }}>
      <Stepper value={qty} step={opt.step} min={opt.step} max={unit === 'g' ? 5000 : 100} onChange={setQty} ariaLabel="Amount" unit={unit === 'g' ? 'g' : ''} />
    </div>
    <div className="card" style={{ textAlign: 'center' }} role="status">
      {m ? <><div className="big">{kcalText(m.kcal)} <span className="muted" style={{ fontSize: 'var(--fs-callout)' }}>kcal</span></div>
        <div className="muted small">{gText(g)} g · protein {gText(m.p)} g · carbs {gText(m.c)} g · fat {gText(m.f)} g</div></>
        : <div className="muted small">That amount does not work for this food.</div>}
    </div>
    <Button variant="primary" disabled={g == null || busy} onClick={save}>Add to {SLOTS.find(s => s.id === slot)?.label.toLowerCase()}</Button>
  </>
}

function QuickAdd({ date, slot, setSlot, back, done }) {
  const [name, setName] = useState('')
  const [kcal, setKcal] = useState(null)
  const [p, setP] = useState(null), [c, setC] = useState(null), [f, setF] = useState(null)
  const [busy, setBusy] = useState(false)
  const save = async () => {
    if (kcal == null || busy) return
    setBusy(true)
    try {
      const r = await log(uid(), '/api/diary/food', { date, slot, name, kcal, p, c, f }, { name: name.trim() || 'Quick add', src: 'quick', kcal, p, c, f })
      toast(r.waiting ? KEPT : 'Added')
      done()
    } catch (e) { toast(e.message || 'Could not save that') } finally { setBusy(false) }
  }
  return <>
    <button type="button" className="btn ghost sm" onClick={back} style={{ marginBottom: 6 }}><Icon name="chevronLeft" /> Search</button>
    <h3 style={{ marginTop: 0 }}>Quick add</h3>
    <div className="muted small" style={{ marginBottom: 10 }}>For a restaurant meal or a packet with the numbers on it.</div>
    <Segmented options={SLOT_OPTIONS} value={slot} onChange={setSlot} />
    <div className="calc-form" style={{ marginTop: 12 }}>
      <label className="measure-field"><span>Name</span><TextField value={name} onChange={e => setName(e.target.value)} placeholder="Restaurant thali" maxLength={80} /></label>
      <label className="measure-field"><span>Calories</span><NumberField nullable decimal={false} value={kcal} onChange={setKcal} /><span className="muted">kcal</span></label>
      <label className="measure-field"><span>Protein</span><NumberField nullable value={p} onChange={setP} /><span className="muted">g</span></label>
      <label className="measure-field"><span>Carbs</span><NumberField nullable value={c} onChange={setC} /><span className="muted">g</span></label>
      <label className="measure-field"><span>Fat</span><NumberField nullable value={f} onChange={setF} /><span className="muted">g</span></label>
    </div>
    <div style={{ height: 12 }} />
    <Button variant="primary" disabled={kcal == null || busy} onClick={save}>Add</Button>
  </>
}

/** Search and log. `done()` reloads the day. */
export function FoodAddSheet({ date, slot: startSlot, done, close }) {
  const [slot, setSlot] = useState(startSlot)
  const [q, setQ] = useState('')
  const [res, setRes] = useState(null)
  const [pick, setPick] = useState(null)   // a food, or 'quick'
  const seq = useRef(0)
  useEffect(() => {
    const n = ++seq.current
    const tm = setTimeout(() => {
      api('/api/foods/search?q=' + encodeURIComponent(q.trim())).then(r => { if (!q.trim()) keepRecent(uid(), r); if (n === seq.current) setRes(r) })
        .catch(e => { if (n === seq.current) setRes({ ...(noAnswer(e) && !q.trim() ? keptRecent(uid()) : null), error: noAnswer(e) ? 'No connection. Pick a recent food, or use Quick add.' : e.message }) })
    }, q ? 220 : 0)
    return () => clearTimeout(tm)
  }, [q])
  const finish = () => { done(); close() }
  const openFood = async (f) => {
    const choose = x => { keepFood(uid(), x); setPick(x) }
    if (f.per100) return choose(f)
    const id = f.ref || f.id
    try { choose((await api('/api/foods/item?id=' + encodeURIComponent(id))).food) }
    catch (e) { const kept = noAnswer(e) && keptFood(uid(), id); if (kept) setPick(kept); else toast(noAnswer(e) ? 'No connection. Use Quick add for now.' : e.message) }
  }

  if (pick === 'quick') return <QuickAdd date={date} slot={slot} setSlot={setSlot} back={() => setPick(null)} done={finish} />
  if (pick) return <PortionPicker food={pick} date={date} slot={slot} setSlot={setSlot} back={() => setPick(null)} done={finish} />

  return <>
    <h3>Add food</h3>
    <SearchField value={q} onChange={e => setQ(e.target.value)} onClear={() => setQ('')} placeholder="Dal, roti, paneer…" autoFocus />
    <div style={{ display: 'flex', gap: 8, margin: '10px 0' }}>
      <Button size="sm" icon="bolt" onClick={() => setPick('quick')}>Quick add</Button>
      <Button size="sm" variant="ghost" icon="list" onClick={() => { close(); ourFoodsSheet() }}>Our foods & recipes</Button>
    </div>
    {res?.error && <div className="muted small" role="alert">{res.error}</div>}
    {res && !q.trim() && <>
      {res.recent?.length > 0 && <><div className="muted small" style={{ margin: '8px 2px 2px' }}>Recent</div>
        {res.recent.map(r => <FoodRow key={r.ref} f={{ id: r.ref, name: r.name }} note={r.unitName ? 'last time: ' + r.qty + ' ' + r.unitName : r.unit === 'g' ? 'last time: ' + r.qty + ' g' : 'last time: ' + r.qty + ' ' + r.unit} onPick={openFood} />)}</>}
      {res.ours?.length > 0 && <><div className="muted small" style={{ margin: '12px 2px 2px' }}>Our foods & recipes</div>
        {res.ours.map(f => <FoodRow key={f.id} f={f} onPick={openFood} />)}</>}
      {!res.recent?.length && !res.ours?.length && <div className="muted small" style={{ marginTop: 8 }}>Type to search. Indian dishes come with their usual serving, like a katori of dal or one chapati.</div>}
    </>}
    {res && q.trim() && <>
      {[...(res.ours || []), ...(res.foods || [])].map(f => <FoodRow key={f.id} f={f} onPick={openFood} />)}
      {!res.ours?.length && !res.foods?.length && <div className="muted small" style={{ marginTop: 8 }}>Nothing found. Try another word (toor, arhar, moong), add it under Our foods, or use Quick add.</div>}
      {res.imported === false && <div className="muted small" style={{ marginTop: 8 }}>The Indian food list is not on this server yet. An admin can add it from the Food screen.</div>}
    </>}
  </>
}

export const foodAddSheet = ({ date, slot, done }) => useUI.getState().openSheet(close => <FoodAddSheet date={date} slot={slot} done={done} close={close} />)

/** One logged entry: what it was, and Remove. */
export function EntrySheet({ entry, date, done, close }) {
  const [busy, setBusy] = useState(false)
  const remove = async () => {
    if (entry.waiting) { dropWaiting(uid(), entry.id); done(); return close() }
    setBusy(true)
    try { await post('/api/diary/food/remove', { date, id: entry.id }); done(); close() }
    catch (e) { toast(e.message || 'Could not remove it') } finally { setBusy(false) }
  }
  return <>
    <h3>{entry.name}</h3>
    <div className="muted small">{entry.g ? gText(entry.g) + ' g · ' : ''}{entry.src === 'quick' ? 'Quick add · ' : ''}<MacroLine m={entry} /></div>
    <div style={{ height: 14 }} />
    <Button icon="trash" disabled={busy} onClick={remove}>Remove</Button>
    <div style={{ height: 8 }} />
    <Button variant="ghost" className="dim" onClick={close}>Close</Button>
  </>
}

/** Edit the habit list (up to 8). */
export function HabitsSheet({ habits, done, close }) {
  const [list, setList] = useState(() => habits.map(h => h.name))
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const add = name => { const n = name.trim(); if (n && list.length < 8 && !list.some(x => x.toLowerCase() === n.toLowerCase())) setList([...list, n]); setDraft('') }
  const save = async () => {
    setBusy(true)
    try { await post('/api/diary/habits', { habits: list }); done(); close() }
    catch (e) { toast(e.message || 'Could not save') } finally { setBusy(false) }
  }
  return <>
    <h3>Habits</h3>
    <div className="muted small" style={{ marginBottom: 10 }}>Small things you want to do most days. The week shows how often, as a %, with no streak to break.</div>
    {list.map((h, i) => <div key={h} className="row between" style={{ padding: '8px 2px', borderBottom: '1px solid var(--sep)' }}>
      <span>{h}</span><button type="button" className="iconbtn" aria-label={'Remove ' + h} onClick={() => setList(list.filter((_, j) => j !== i))}><Icon name="xmark" /></button></div>)}
    {list.length < 8 && <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
      <TextField value={draft} onChange={e => setDraft(e.target.value)} placeholder="New habit" maxLength={40} onKeyDown={e => { if (e.key === 'Enter') add(draft) }} />
      <Button size="sm" onClick={() => add(draft)} disabled={!draft.trim()}>Add</Button></div>}
    {list.length < 8 && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
      {SUGGESTED_HABITS.filter(s => !list.some(x => x.toLowerCase() === s.toLowerCase())).map(s => <Button key={s} size="sm" variant="ghost" onClick={() => add(s)}>+ {s}</Button>)}</div>}
    <div style={{ height: 14 }} />
    <Button variant="primary" disabled={busy} onClick={save}>Save</Button>
  </>
}

const GOALS = [{ value: 'lose', label: 'Lose' }, { value: 'maintain', label: 'Keep' }, { value: 'gain', label: 'Gain' }]

/** Own targets, worked out or typed; or back to the trainer's plan. */
export function TargetsSheet({ current, from, done, close }) {
  const t0 = current || {}
  const [kcal, setKcal] = useState(t0.kcal ?? null)
  const [p, setP] = useState(t0.p ?? null), [c, setC] = useState(t0.c ?? null), [f, setF] = useState(t0.f ?? null)
  const [water, setWater] = useState(t0.water ?? 2500)
  const [calc, setCalc] = useState(false)
  const [inp, setInp] = useState({ sex: 'male', age: null, heightCm: null, weightKg: null, activity: 'moderate', goal: 'maintain' })
  const [busy, setBusy] = useState(false)
  const workOut = async () => {
    try {
      const r = await post('/api/diary/targets/work-out', { inputs: inp })
      setKcal(r.targets.kcal); setP(r.targets.p); setC(r.targets.c); setF(r.targets.f); setCalc(false)
    } catch (e) { toast(e.message || 'Could not work it out') }
  }
  const save = async (body) => {
    setBusy(true)
    try { await post('/api/diary/targets', body); done(); close() }
    catch (e) { toast(e.message || 'Could not save') } finally { setBusy(false) }
  }
  const field = (label, v, set, unit, decimal = false) => <label className="measure-field"><span>{label}</span><NumberField nullable decimal={decimal} value={v} onChange={set} /><span className="muted">{unit}</span></label>
  return <>
    <h3>Daily targets</h3>
    {from === 'plan' && <div className="muted small" style={{ marginBottom: 10 }}>These come from your trainer's plan. Saving here sets your own instead.</div>}
    {!calc && <Button size="sm" icon="calculator" onClick={() => setCalc(true)}>Work it out for me</Button>}
    {calc && <div className="card">
      <div className="muted small" style={{ marginBottom: 8 }}>The same maths and safety limits as a coach's plan. Weight loss is capped at 1% of body weight a week.</div>
      <Segmented options={[{ value: 'male', label: 'Male' }, { value: 'female', label: 'Female' }]} value={inp.sex} onChange={v => setInp({ ...inp, sex: v })} />
      <div className="calc-form" style={{ marginTop: 10 }}>
        {field('Age', inp.age, v => setInp({ ...inp, age: v }), 'years')}
        {field('Height', inp.heightCm, v => setInp({ ...inp, heightCm: v }), 'cm', true)}
        {field('Weight', inp.weightKg, v => setInp({ ...inp, weightKg: v }), 'kg', true)}
        <SelectRow title="I exercise" sheetTitle="I exercise" value={inp.activity} onChange={v => setInp({ ...inp, activity: v })} options={ACTIVITY_LEVELS.map(l => ({ value: l.value, label: l.label }))} />
        <Segmented options={GOALS} value={inp.goal} onChange={v => setInp({ ...inp, goal: v })} />
      </div>
      <div style={{ height: 10 }} />
      <Button variant="primary" size="sm" onClick={workOut}>Work out</Button>
    </div>}
    <div className="calc-form" style={{ marginTop: 12 }}>
      {field('Calories', kcal, setKcal, 'kcal')}
      {field('Protein', p, setP, 'g')}
      {field('Carbs', c, setC, 'g')}
      {field('Fat', f, setF, 'g')}
      {field('Water', water, setWater, 'ml')}
    </div>
    <div style={{ height: 14 }} />
    <Button variant="primary" disabled={busy || kcal == null} onClick={() => save({ kcal, p, c, f, water })}>Save</Button>
    {from === 'own' && <><div style={{ height: 8 }} /><Button variant="ghost" disabled={busy} onClick={() => save({ clear: true })}>Use my trainer's plan instead</Button></>}
    <div className="muted small" style={{ marginTop: 10 }}>A guide, not medical advice.</div>
  </>
}

// ── Our foods and recipes
function NewFood({ back, saved }) {
  const [name, setName] = useState('')
  const [basis, setBasis] = useState('100g')
  const [servingG, setServingG] = useState(null), [servingName, setServingName] = useState('')
  const [kcal, setKcal] = useState(null), [p, setP] = useState(null), [c, setC] = useState(null), [f, setF] = useState(null)
  const save = async () => {
    try { await post('/api/household/food', { name, basis, servingG, servingName, kcal, p, c, f }); toast('Saved'); saved() }
    catch (e) { toast(e.message || 'Could not save') }
  }
  return <>
    <button type="button" className="btn ghost sm" onClick={back}><Icon name="chevronLeft" /> Back</button>
    <h3>New food</h3>
    <div className="muted small" style={{ marginBottom: 10 }}>From a label: per 100 g, or per serving.</div>
    <label className="measure-field"><span>Name</span><TextField value={name} onChange={e => setName(e.target.value)} maxLength={80} /></label>
    <div style={{ height: 8 }} />
    <Segmented options={[{ value: '100g', label: 'Per 100 g' }, { value: 'serving', label: 'Per serving' }]} value={basis} onChange={setBasis} />
    <div className="calc-form" style={{ marginTop: 10 }}>
      <label className="measure-field"><span>Serving</span><TextField value={servingName} onChange={e => setServingName(e.target.value)} placeholder="bar, slice, katori" maxLength={30} /></label>
      <label className="measure-field"><span>Serving weight</span><NumberField nullable value={servingG} onChange={setServingG} /><span className="muted">g</span></label>
      <label className="measure-field"><span>Calories</span><NumberField nullable value={kcal} onChange={setKcal} /><span className="muted">kcal</span></label>
      <label className="measure-field"><span>Protein</span><NumberField nullable value={p} onChange={setP} /><span className="muted">g</span></label>
      <label className="measure-field"><span>Carbs</span><NumberField nullable value={c} onChange={setC} /><span className="muted">g</span></label>
      <label className="measure-field"><span>Fat</span><NumberField nullable value={f} onChange={setF} /><span className="muted">g</span></label>
    </div>
    <div style={{ height: 12 }} />
    <Button variant="primary" disabled={!name.trim() || kcal == null} onClick={save}>Save</Button>
  </>
}

function NewRecipe({ back, saved }) {
  const [name, setName] = useState('')
  const [items, setItems] = useState([])   // { ref, name, g }
  const [q, setQ] = useState('')
  const [hits, setHits] = useState([])
  const [cookedG, setCookedG] = useState(null)
  const [servings, setServings] = useState(null), [servingName, setServingName] = useState('katori')
  useEffect(() => {
    if (!q.trim()) { setHits([]); return }
    const tm = setTimeout(() => api('/api/foods/search?q=' + encodeURIComponent(q.trim())).then(r => setHits([...(r.ours || []).filter(x => x.kind !== 'recipe'), ...(r.foods || [])].slice(0, 8))).catch(() => {}), 220)
    return () => clearTimeout(tm)
  }, [q])
  const total = items.reduce((t, i) => t + (Number(i.g) || 0), 0)
  const save = async () => {
    try { await post('/api/household/recipe', { name, ingredients: items.map(i => ({ ref: i.ref, g: i.g })), cookedG, servings, servingName }); toast('Saved'); saved() }
    catch (e) { toast(e.message || 'Could not save') }
  }
  return <>
    <button type="button" className="btn ghost sm" onClick={back}><Icon name="chevronLeft" /> Back</button>
    <h3>New recipe</h3>
    <div className="muted small" style={{ marginBottom: 10 }}>Weigh what goes in, and the pot when it is done. Then either of you can log a katori of it.</div>
    <label className="measure-field"><span>Name</span><TextField value={name} onChange={e => setName(e.target.value)} placeholder="Our toor dal" maxLength={80} /></label>
    <div className="muted small" style={{ margin: '12px 2px 4px' }}>Ingredients</div>
    {items.map((i, k) => <div key={i.ref + k} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '6px 2px', borderBottom: '1px solid var(--sep)' }}>
      <span style={{ flex: 1 }}>{i.name}</span>
      <NumberField value={i.g} onChange={v => setItems(items.map((x, j) => j === k ? { ...x, g: v } : x))} /><span className="muted small">g</span>
      <button type="button" className="iconbtn" aria-label={'Remove ' + i.name} onClick={() => setItems(items.filter((_, j) => j !== k))}><Icon name="xmark" /></button>
    </div>)}
    <SearchField value={q} onChange={e => setQ(e.target.value)} onClear={() => setQ('')} placeholder="Add an ingredient" />
    {hits.map(h => <FoodRow key={h.id} f={h} onPick={x => { setItems([...items, { ref: x.id, name: x.name, g: 100 }]); setQ('') }} />)}
    <div className="calc-form" style={{ marginTop: 12 }}>
      <label className="measure-field"><span>Cooked weight</span><NumberField nullable value={cookedG} onChange={setCookedG} placeholder={total ? String(Math.round(total)) : ''} /><span className="muted">g</span></label>
      <label className="measure-field"><span>Servings</span><NumberField nullable decimal={false} value={servings} onChange={setServings} /></label>
      <label className="measure-field"><span>Serving is a</span><TextField value={servingName} onChange={e => setServingName(e.target.value)} maxLength={30} /></label>
    </div>
    <div className="muted small" style={{ marginTop: 6 }}>No cooked weight? The ingredients' total ({Math.round(total)} g) is used.</div>
    <div style={{ height: 12 }} />
    <Button variant="primary" disabled={!name.trim() || !items.length} onClick={save}>Save</Button>
  </>
}

export function OurFoodsSheet({ close }) {
  const [items, setItems] = useState(null)
  const [mode, setMode] = useState(null)   // null | 'food' | 'recipe'
  const load = () => api('/api/household').then(r => setItems(r.items)).catch(e => toast(e.message))
  useEffect(() => { load() }, [])
  if (mode === 'food') return <NewFood back={() => setMode(null)} saved={() => { setMode(null); load() }} />
  if (mode === 'recipe') return <NewRecipe back={() => setMode(null)} saved={() => { setMode(null); load() }} />
  const remove = async id => {
    try { await post('/api/household/remove', { id }); load() } catch (e) { toast(e.message) }
  }
  return <>
    <h3>Our foods & recipes</h3>
    <div className="muted small" style={{ marginBottom: 10 }}>Shared with your partner, if you have linked one. Only whoever added an item can delete it.</div>
    <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
      <Button size="sm" icon="plus" onClick={() => setMode('food')}>Food from a label</Button>
      <Button size="sm" icon="plus" onClick={() => setMode('recipe')}>Recipe</Button>
    </div>
    {items && !items.length && <div className="muted small">Nothing yet.</div>}
    {(items || []).map(i => <div key={i.id} className="row between" style={{ padding: '9px 2px', borderBottom: '1px solid var(--sep)' }}>
      <span style={{ flex: 1 }}><span style={{ display: 'block', fontWeight: 600 }}>{i.name}</span>
        <span className="muted small">{i.kind === 'recipe' ? 'Recipe · ' : ''}{Math.round(i.per100.kcal)} kcal per 100 g{i.serving ? ' · ' + i.serving.unit + ' ' + Math.round(i.serving.g) + ' g' : ''}{i.mine ? '' : ' · from your partner'}</span></span>
      {i.mine && <button type="button" className="iconbtn" aria-label={'Delete ' + i.name} onClick={() => remove(i.id)}><Icon name="trash" /></button>}
    </div>)}
    <div style={{ height: 12 }} />
    <Button variant="ghost" className="dim" onClick={close}>Close</Button>
  </>
}

export const ourFoodsSheet = () => useUI.getState().openSheet(close => <OurFoodsSheet close={close} />)
