// The Food screen's sheets: add a food (search, portion, Quick add), our foods and recipes, and
// targets. Everything is saved on the server (api/diary.js, api/household.js), which works the
// numbers out again; the preview here uses the same maths (api/food-core.js). English only, like
// the rest of the Fitrix additions.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useUI } from '../store/useUI.js'
import { useStore } from '../store/useStore.js'
import { api } from '../lib/api.js'
import { dropWaiting, keepFood, keepRecent, keptFood, keptRecent, log, newCid, noAnswer, showFood } from '../lib/food-queue.js'
import { SLOTS, portionOptions, gramsFor, macrosFor, kcalText, gText } from '../lib/food-diary.js'
import Icon from './Icon.jsx'
import { Button, NumberField, Segmented, SearchField, Stepper, TextField, SelectRow } from './ui.jsx'

const post = (url, body) => api(url, { method: 'POST', body: JSON.stringify(body) })
const toast = msg => useUI.getState().toast(msg)
const uid = () => useStore.getState().user?.id
const KEPT = 'Kept on this phone. It is sent when you are back online.'
const SLOT_OPTIONS = SLOTS.map(s => ({ value: s.id, label: s.label }))

/** One line of a form: a word, what you type, and its unit. */
const Field = ({ label, unit, children }) => <label className="calm-field"><span>{label}</span>{children}{unit && <i>{unit}</i>}</label>

function MacroLine({ m }) {
  return <span className="muted small">{kcalText(m.kcal)} kcal · P {gText(m.p)} · C {gText(m.c)} · F {gText(m.f)}</span>
}

/** What a food's name says it may hold, of the allergies this person ticked (api/allergens.js). */
const mayText = f => 'May contain ' + f.may.join(', ')

function FoodRow({ f, onPick, note }) {
  return <button type="button" className="food-row" onClick={() => onPick(f)}
    style={{ display: 'flex', width: '100%', gap: 10, alignItems: 'center', textAlign: 'start', background: 'none', border: 0, borderBottom: '1px solid var(--sep)', padding: '10px 2px', font: 'inherit', color: 'inherit', cursor: 'pointer' }}>
    <span style={{ flex: 1, minWidth: 0 }}>
      <span style={{ display: 'block', fontWeight: 600 }}>{f.name}</span>
      <span className="muted small">{note || (Math.round(f.per100?.kcal ?? 0) + ' kcal per 100 g' + (f.serving ? ' · ' + f.serving.unit + ' ' + Math.round(f.serving.g) + ' g' : ''))}{f.src === 'ours' ? ' · ours' : ''}</span>
      {f.may?.length > 0 && <span className="small food-may">{mayText(f)}</span>}
    </span>
    <Icon name="plusCircle" />
  </button>
}

/**
 * Pick an amount of one food and log it. With `take` nothing is logged: the food, amount and portion go back
 * to the list they came from (views/CoachMeal.jsx), which has its own meal. `start`: { qty, unit } to open on.
 */
function PortionPicker({ food, put, slot, setSlot, back, done, take = null, start = null }) {
  const opts = useMemo(() => portionOptions(food), [food])
  const [unit, setUnit] = useState(opts.some(o => o.unit === start?.unit) ? start.unit : opts[0].unit)
  const opt = opts.find(o => o.unit === unit) || opts[0]
  const [qty, setQty] = useState(start && start.unit === unit ? start.qty : opt.start)
  const [busy, setBusy] = useState(false)
  const g = gramsFor(food, qty, unit)
  const m = g == null ? null : macrosFor(food, g)
  const pickUnit = u => { setUnit(u); setQty((opts.find(o => o.unit === u) || opts[0]).start) }
  const save = async () => {
    if (g == null || busy) return
    if (take) { take({ food, ...showFood(food, qty, unit) }); return done() }
    setBusy(true)
    try {
      const r = await put({ slot, ref: food.id, qty, unit }, showFood(food, qty, unit))
      toast(r.waiting ? KEPT : 'Added ' + food.name)
      done()
    } catch (e) { toast(e.message || 'Could not save that') } finally { setBusy(false) }
  }
  return <>
    <button type="button" className="btn ghost sm calm-flush" onClick={back} style={{ marginBottom: 6 }}><Icon name="chevronLeft" /> {start ? 'Another food' : 'Search'}</button>
    <h3 style={{ marginTop: 0 }}>{food.name}</h3>
    {food.est && <p className="muted small" role="note">A fried dish: the oil in it is an estimate.</p>}
    {food.may?.length > 0 && <p className="small food-may" role="note">{mayText(food)}. Check the label.</p>}
    {food.kind === 'recipe' && food.ingredients && <div className="muted small" style={{ marginBottom: 8 }}>{food.ingredients.map(i => i.name + ' ' + Math.round(i.g) + ' g').join(', ')}</div>}
    {!take && <><Segmented options={SLOT_OPTIONS} value={slot} onChange={setSlot} /><div style={{ height: 12 }} /></>}
    <SelectRow title="Portion" sheetTitle="Portion" value={unit} onChange={pickUnit} options={opts.map(o => ({ value: o.unit, label: o.label }))} />
    <div style={{ display: 'flex', justifyContent: 'center', margin: '12px 0' }}>
      <Stepper value={qty} step={opt.step} min={opt.step} max={unit === 'g' ? 5000 : 100} onChange={setQty} ariaLabel="Amount" unit={unit === 'g' ? 'g' : ''} />
    </div>
    <div className="card" style={{ textAlign: 'center' }} role="status">
      {m ? <><div className="big">{kcalText(m.kcal)} <span className="muted" style={{ fontSize: 'var(--fs-callout)' }}>kcal</span></div>
        <div className="muted small">{gText(g)} g · protein {gText(m.p)} g · carbs {gText(m.c)} g · fat {gText(m.f)} g</div></>
        : <div className="muted small">That amount does not work for this food.</div>}
    </div>
    <Button variant="primary" disabled={g == null || busy} onClick={save}>{take ? 'Done' : 'Add to ' + SLOTS.find(s => s.id === slot)?.label.toLowerCase()}</Button>
  </>
}

function QuickAdd({ put, slot, setSlot, back, done }) {
  const [name, setName] = useState('')
  const [kcal, setKcal] = useState(null)
  const [p, setP] = useState(null), [c, setC] = useState(null), [f, setF] = useState(null)
  const [busy, setBusy] = useState(false)
  const save = async () => {
    if (kcal == null || busy) return
    setBusy(true)
    try {
      const r = await put({ slot, name, kcal, p, c, f }, { name: name.trim() || 'Quick add', src: 'quick', kcal, p, c, f })
      toast(r.waiting ? KEPT : 'Added')
      done()
    } catch (e) { toast(e.message || 'Could not save that') } finally { setBusy(false) }
  }
  return <>
    <button type="button" className="btn ghost sm calm-flush" onClick={back} style={{ marginBottom: 6 }}><Icon name="chevronLeft" /> Search</button>
    <h3 style={{ marginTop: 0 }}>Quick add</h3>
    <div className="muted small" style={{ marginBottom: 10 }}>For a restaurant meal or a packet with the numbers on it.</div>
    <Segmented options={SLOT_OPTIONS} value={slot} onChange={setSlot} />
    <div className="calm-fields">
      <Field label="Name"><TextField value={name} onChange={e => setName(e.target.value)} placeholder="Restaurant thali" maxLength={80} /></Field>
      <Field label="Calories" unit="kcal"><NumberField nullable decimal={false} value={kcal} onChange={setKcal} /></Field>
      <Field label="Protein" unit="g"><NumberField nullable value={p} onChange={setP} /></Field>
      <Field label="Carbs" unit="g"><NumberField nullable value={c} onChange={setC} /></Field>
      <Field label="Fat" unit="g"><NumberField nullable value={f} onChange={setF} /></Field>
    </div>
    <div style={{ height: 12 }} />
    <Button variant="primary" disabled={kcal == null || busy} onClick={save}>Add</Button>
  </>
}

/**
 * Search and log. `done()` reloads the day. With `toDiet` the food goes into the person's own diet instead
 * (views/Diet.jsx), which needs the server: nothing of it waits on the phone. With `take` it only picks
 * (see PortionPicker), opening on `start` ({ food, qty, unit }) or a search for `find`. `tell` opens "What did
 * you eat?" (views/CoachMeal.jsx).
 */
export function FoodAddSheet({ date, slot: startSlot, done, close, toDiet = false, take = null, start = null, find = '', tell = null, remove = null }) {
  const put = (body, show) => (toDiet ? post('/api/diet/item', { ...body, cid: newCid() }) : log(uid(), '/api/diary/food', { date, ...body }, show))
  const [slot, setSlot] = useState(startSlot)
  const [q, setQ] = useState(find)
  const [res, setRes] = useState(null)
  const [pick, setPick] = useState(start?.food || null)   // a food, or 'quick'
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
  // One meal of their own diet, eaten as written.
  const logging = useRef(false)
  const logMeal = async m => {
    if (logging.current) return
    logging.current = true
    try { await post('/api/diet/log', { date, slot: m.slot, cid: newCid() }); toast(SLOTS.find(s => s.id === m.slot)?.label + ' added'); finish() }
    catch (e) { logging.current = false; toast(noAnswer(e) ? 'No connection. Add the foods one by one for now.' : e.message) }
  }
  const openFood = async (f) => {
    const choose = x => { keepFood(uid(), x); setPick(x) }
    if (f.per100) return choose(f)
    const id = f.ref || f.id
    try { choose((await api('/api/foods/item?id=' + encodeURIComponent(id))).food) }
    catch (e) { const kept = noAnswer(e) && keptFood(uid(), id); if (kept) setPick(kept); else toast(noAnswer(e) ? 'No connection. Use Quick add for now.' : e.message) }
  }

  if (pick === 'quick') return <QuickAdd put={put} slot={slot} setSlot={setSlot} back={() => setPick(null)} done={finish} />
  if (pick) return <>
    <PortionPicker key={pick.id} food={pick} put={put} slot={slot} setSlot={setSlot} back={() => setPick(null)} done={finish} take={take} start={pick === start?.food ? start : null} />
    {remove && pick === start?.food && <><div style={{ height: 8 }} /><Button variant="ghost" className="dim" onClick={() => { remove(); close() }}>Take it off the list</Button></>}
  </>

  return <>
    <h3>{take ? 'Choose the food' : toDiet ? 'Add to my diet' : 'Add food'}</h3>
    <SearchField value={q} onChange={e => setQ(e.target.value)} onClear={() => setQ('')} placeholder="Dal, roti, paneer…" autoFocus />
    {!take && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, margin: '10px 0' }}>
      {tell && <Button size="sm" className="calm-flush" icon="camera" onClick={() => { close(); tell() }}>Tell Coach</Button>}
      <Button size="sm" className={tell ? '' : 'calm-flush'} icon="bolt" onClick={() => setPick('quick')}>Quick add</Button>
      <Button size="sm" variant="ghost" className={tell ? 'calm-flush' : ''} icon="list" onClick={() => { close(); ourFoodsSheet() }}>Our foods & recipes</Button>
    </div>}
    {res?.error && <div className="muted small" role="alert">{res.error}</div>}
    {res && !q.trim() && <>
      {!toDiet && !take && res.diet?.length > 0 && <><div className="muted small" style={{ margin: '8px 2px 2px' }}>My diet</div>
        {res.diet.map(m => <FoodRow key={m.slot} f={{ name: SLOTS.find(s => s.id === m.slot)?.label }} note={kcalText(m.kcal) + ' kcal: ' + m.names.join(', ')} onPick={() => logMeal(m)} />)}</>}
      {res.recent?.length > 0 && <><div className="muted small" style={{ margin: '8px 2px 2px' }}>Recent</div>
        {res.recent.map(r => <FoodRow key={r.ref} f={{ id: r.ref, name: r.name, may: r.may }} note={r.unitName ? 'last time: ' + r.qty + ' ' + r.unitName : r.unit === 'g' ? 'last time: ' + r.qty + ' g' : 'last time: ' + r.qty + ' ' + r.unit} onPick={openFood} />)}</>}
      {res.ours?.length > 0 && <><div className="muted small" style={{ margin: '12px 2px 2px' }}>Our foods & recipes</div>
        {res.ours.map(f => <FoodRow key={f.id} f={f} onPick={openFood} />)}</>}
      {!res.recent?.length && !res.ours?.length && <div className="muted small" style={{ marginTop: 8 }}>Type to search. Indian dishes come with their usual serving, like a katori of dal or one chapati.</div>}
    </>}
    {res && q.trim() && <>
      {[...(res.ours || []), ...(res.foods || [])].map(f => <FoodRow key={f.id} f={f} onPick={openFood} />)}
      {!res.ours?.length && !res.foods?.length && <div className="muted small" style={{ marginTop: 8 }}>Nothing found. {take ? 'Try a shorter word, or take it off the list and use Quick add for it.' : 'Try a shorter word, add it under Our foods, or use Quick add.'}</div>}
      {res.imported === false && <div className="muted small" style={{ marginTop: 8 }}>The Indian food list is not on this server yet. An admin can add it from the Food screen.</div>}
    </>}
    {take && remove && <><div style={{ height: 12 }} /><Button variant="ghost" className="dim" onClick={() => { remove(); close() }}>Take it off the list</Button></>}
  </>
}

export const foodAddSheet = ({ date, slot, done, tell }) => useUI.getState().openSheet(close => <FoodAddSheet date={date} slot={slot} done={done} close={close} tell={tell} />)

/** One row of "What did you eat?": its amount, another food for it, or off the list. */
export const mealRowSheet = ({ row, take, remove }) => useUI.getState().openSheet(close => <FoodAddSheet take={take} remove={remove} done={() => {}} close={close}
  start={row.food ? { food: row.food, qty: row.qty, unit: row.unit } : null} find={row.food ? '' : row.said} />)

export const dietAddSheet = ({ slot, done }) => useUI.getState().openSheet(close => <FoodAddSheet toDiet slot={slot} done={done} close={close} />)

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

/** Own targets, worked out or typed; or back to the trainer's plan. */
/** Daily targets, typed. `workOut` opens the setup, which works them out (views/Setup.jsx). */
export function TargetsSheet({ current, from, done, close, workOut = null }) {
  const t0 = current || {}
  const [kcal, setKcal] = useState(t0.kcal ?? null)
  const [p, setP] = useState(t0.p ?? null), [c, setC] = useState(t0.c ?? null), [f, setF] = useState(t0.f ?? null)
  const [water, setWater] = useState(t0.water ?? 2500)
  const [busy, setBusy] = useState(false)
  const save = async (body) => {
    setBusy(true)
    try { await post('/api/diary/targets', body); done(); close() }
    catch (e) { toast(e.message || 'Could not save') } finally { setBusy(false) }
  }
  const field = (label, v, set, unit, decimal = false) => <Field label={label} unit={unit}><NumberField nullable decimal={decimal} value={v} onChange={set} /></Field>
  return <>
    <h3>Daily targets</h3>
    {from === 'plan' && <div className="muted small" style={{ marginBottom: 10 }}>These come from your trainer's plan. Saving here sets your own instead.</div>}
    {workOut && <Button size="sm" className="calm-flush" icon="calculator" onClick={() => { close(); workOut() }}>Work it out for me</Button>}
    <div className="calm-fields">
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
    <button type="button" className="btn ghost sm calm-flush" onClick={back}><Icon name="chevronLeft" /> Back</button>
    <h3>New food</h3>
    <div className="muted small" style={{ marginBottom: 10 }}>From a label: per 100 g, or per serving.</div>
    <Field label="Name"><TextField value={name} onChange={e => setName(e.target.value)} maxLength={80} /></Field>
    <div style={{ height: 8 }} />
    <Segmented options={[{ value: '100g', label: 'Per 100 g' }, { value: 'serving', label: 'Per serving' }]} value={basis} onChange={setBasis} />
    <div className="calm-fields">
      <Field label="Serving"><TextField value={servingName} onChange={e => setServingName(e.target.value)} placeholder="bar, slice, katori" maxLength={30} /></Field>
      <Field label="Serving weight" unit="g"><NumberField nullable value={servingG} onChange={setServingG} /></Field>
      <Field label="Calories" unit="kcal"><NumberField nullable value={kcal} onChange={setKcal} /></Field>
      <Field label="Protein" unit="g"><NumberField nullable value={p} onChange={setP} /></Field>
      <Field label="Carbs" unit="g"><NumberField nullable value={c} onChange={setC} /></Field>
      <Field label="Fat" unit="g"><NumberField nullable value={f} onChange={setF} /></Field>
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
    <button type="button" className="btn ghost sm calm-flush" onClick={back}><Icon name="chevronLeft" /> Back</button>
    <h3>New recipe</h3>
    <div className="muted small" style={{ marginBottom: 10 }}>Weigh what goes in, and the pot when it is done. Then either of you can log a katori of it.</div>
    <Field label="Name"><TextField value={name} onChange={e => setName(e.target.value)} placeholder="Our toor dal" maxLength={80} /></Field>
    <div className="muted small" style={{ margin: '12px 2px 4px' }}>Ingredients</div>
    <div className="calm-fields">{items.map((i, k) => <div key={i.ref + k} className="calm-field"><span>{i.name}</span>
      <NumberField aria-label={i.name + ', grams'} value={i.g} onChange={v => setItems(items.map((x, j) => j === k ? { ...x, g: v } : x))} /><i>g</i>
      <button type="button" className="iconbtn" aria-label={'Remove ' + i.name} onClick={() => setItems(items.filter((_, j) => j !== k))}><Icon name="xmark" /></button>
    </div>)}</div>
    <SearchField value={q} onChange={e => setQ(e.target.value)} onClear={() => setQ('')} placeholder="Add an ingredient" />
    {hits.map(h => <FoodRow key={h.id} f={h} onPick={x => { setItems([...items, { ref: x.id, name: x.name, g: 100 }]); setQ('') }} />)}
    <div className="calm-fields">
      <Field label="Cooked weight" unit="g"><NumberField nullable value={cookedG} onChange={setCookedG} placeholder={total ? String(Math.round(total)) : ''} /></Field>
      <Field label="Servings"><NumberField nullable decimal={false} value={servings} onChange={setServings} /></Field>
      <Field label="Serving is a"><TextField value={servingName} onChange={e => setServingName(e.target.value)} maxLength={30} /></Field>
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
      <Button size="sm" className="calm-flush" icon="plus" onClick={() => setMode('food')}>Food from a label</Button>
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
