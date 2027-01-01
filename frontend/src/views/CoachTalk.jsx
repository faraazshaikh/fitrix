// Coach, in one chat: what you ate, a change to My diet, your workouts, or a question. Type it, say it or take
// a photo. The server sorts what is wanted (api/coach-talk.js), and each want goes to the part that does it:
//   a meal       rows from the food list (api/coach-meal.js), logged with Add
//   My diet      the change with its numbers (api/coach-talk.js), made with one tap
//   workouts     the plan Coach's own jobs and cards (api/coach/, views/CoachChat.jsx)
// Nothing is logged or changed before a tap, and no calorie is ever the AI's. English only.
//
// `food`: opened from Add food, for a day. Everything said there is a meal, so nothing is sorted first.
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useUI } from '../store/useUI.js'
import { useStore } from '../store/useStore.js'
import { api } from '../lib/api.js'
import { todayISO, fmtDate } from '../lib/format.js'
import { listen, listenSupported, listenReady } from '../lib/listen.js'
import { mealPhoto } from '../lib/meal-photo.js'
import { newCid } from '../lib/food-queue.js'
import { plainError } from '../lib/plain-error.js'
import { SLOTS, slotFor, amountText, kcalText, gText, progress, shiftDay } from '../lib/food-diary.js'
import { crisisScreen, CRISIS_MESSAGE } from '../../../api/crisis-core.js'
import { mealRowSheet } from '../components/FoodSheets.jsx'
import { saveChip, chipLabel } from '../lib/checkin-chips.js'
import { stepText } from '../lib/diet-card.js'
import { profileFromSetup, setupCare, setupLines } from '../lib/coach-setup.js'
import { CONSENT_VERSION, appendChat, canRevert, emptyCoach, estimateMs, hasConsent, revertLast } from '../lib/coach.js'
import { JOB_ERRORS, coachVia, disclosure, isCrisis, isDeclined, refinePlan, requestPlan, requestReview, useCoachStatus } from '../lib/coach-api.js'
import { allowAi, consentTarget } from '../lib/coach-consent.js'
import { useCoachThread } from '../lib/use-coach-thread.js'
import { Proposal } from './CoachChat.jsx'
import Icon from '../components/Icon.jsx'
import { Button, TextArea, Segmented } from '../components/ui.jsx'

const post = (url, body, timeout) => api(url, { method: 'POST', body: JSON.stringify(body), ...(timeout ? { timeout } : {}) })
const SLOT_OPTIONS = SLOTS.map(s => ({ value: s.id, label: s.label }))
const HELLO = 'What did you eat? Type it, say it, or take a photo.'
const HELLO_ALL = 'Ask me anything, tell me what you ate or weigh, or what to change in your diet or workouts. Nothing changes until you tap.'
const TRAINING = 'Your workout plan, logged workouts and their notes, weigh-ins from that time, your goal, training days, gym and any injuries'
const START = [
  ['I ate something', 'What did you eat? You can take a photo too.'],
  ['Change my diet', 'What should change? For example: swap rice for roti at dinner, or make my diet fit my target.'],
]
// The workout part refuses in its own classes, each with a line of its own.
const tidy = e => (e?.training && JOB_ERRORS[e.data?.code]) || plainError(e)
const sum = (rows, k) => rows.reduce((t, r) => t + (Number(r[k]) || 0), 0)

export default function CoachTalk({ food = false }) {
  const nav = useNavigate()
  const toast = useUI(s => s.toast)
  const today = todayISO()
  const asked = useSearchParams()[0].get('d')
  const [date, setDate] = useState(/^\d{4}-\d{2}-\d{2}$/.test(asked || '') && asked <= today ? asked : today)
  const [slot, setSlot] = useState(() => slotFor(new Date().getHours()))
  const S = useStore(s => s.S)
  const update = useStore(s => s.update)
  const [turns, setTurns] = useState([{ role: 'coach', text: food ? HELLO : HELLO_ALL }])
  const [diet, setDiet] = useState(null)        // a proposed change to My diet, as the server gave it
  const [chips, setChips] = useState([])        // readings they gave, each saved with a tap
  const [offer, setOffer] = useState(null)      // { kind: 'checkin' | 'plan' | 'intake', ... } a button under what was said
  const [back, setBack] = useState(null)        // 'diet' | 'plan': what Undo takes back
  const status = useCoachStatus(!food)
  const { job, pending, refresh } = status
  const [rows, setRows] = useState([])
  const [text, setText] = useState('')
  const [photo, setPhoto] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [ask, setAsk] = useState(null)          // the go-ahead the server wants: { name, noTraining, sends, retry }
  const [hearing, setHearing] = useState(false)
  const [mic, setMic] = useState(listenSupported)
  const [undo, setUndo] = useState(null)        // { ids, date } of what was added last
  const [picking, setPicking] = useState(false)
  const camera = useRef(null), album = useRef(null), end = useRef(null)
  const cid = useRef(null), alive = useRef(true)

  useEffect(() => {
    alive.current = true
    listenReady().then(v => { if (alive.current) setMic(v) }).catch(() => {})
    return () => { alive.current = false }
  }, [])
  useEffect(() => { end.current?.scrollIntoView?.({ block: 'end' }) }, [turns, rows, busy, ask, photo, diet, offer])
  useEffect(() => { if (job) end.current?.scrollIntoView?.({ block: 'end' }) }, [job?.id])
  // Not past a change to the diet that is still waiting above it.
  useEffect(() => { if (pending && !diet) document.querySelector('.talk-card')?.scrollIntoView?.({ block: 'start' }) }, [pending?.id])

  const coach = line => setTurns(ts => [...ts, { role: 'coach', text: line }])
  // What the workout part says goes into its own kept thread, and from there onto this screen.
  const heard = useCallback(m => { if (!alive.current) return; setTurns(ts => [...ts, { role: 'coach', text: m.text }]); if (m.kind === 'applied') setBack('plan') }, [])
  useCoachThread(food ? null : status, heard)
  const change = next => { cid.current = null; setRows(next) }

  // ── What they ate
  const eat = async msg => {
    const r = await post('/api/coach/meal', {
      text: msg.text, ...(msg.photo ? { photo: msg.photo } : {}), slot,
      draft: rows.map(x => ({ key: x.key, name: x.food?.name || x.said, qty: x.qty || 1, unit: x.unit || 'g', ref: x.food?.id || null })),
    }, 130000)
    if (!alive.current) return
    coach(r.say)
    if (r.crisis) return
    change(r.items || [])
    if (r.meal) setSlot(r.meal)
    if (r.day === 'yesterday') setDate(shiftDay(today, -1))
  }

  // ── My diet
  const askDiet = async text => {
    const r = await post('/api/coach/diet', { text, proposed: diet?.proposed || [] }, 130000)
    if (!alive.current) return
    coach(r.say)
    if (r.crisis) return
    // "I can't do that" leaves what was on the screen as it is.
    if (r.steps?.length) setDiet(r)
  }
  const changeDiet = async () => {
    if (busy) return
    setBusy(true); setError(null)
    try {
      const r = await post('/api/coach/diet/apply', { steps: diet.steps, at: diet.at })
      if (!alive.current) return
      setDiet(null); setBack('diet')
      coach(r.quiet ? 'Done. My diet is changed.' : `Done. Your diet is now ${kcalText(r.total)} calories a day.`)
    } catch (e) { if (alive.current) { if (e.data?.code === 'changed') setDiet(null); setError({ message: plainError(e, 'Could not change that'), retry: null }) } } finally { if (alive.current) setBusy(false) }
  }

  // ── A question, answered from their own food, weight, sleep and plan
  const answer = async text => {
    const earlier = turns.slice(1).slice(-6).map(t => ({ role: t.role, text: t.text || '' }))
    const now = new Date()
    const r = await post('/api/coach/answer', { text, earlier, date: todayISO(), time: String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0') }, 110000)
    if (alive.current) coach(r.say)
  }
  // ── A weight or a measurement they said
  const keepChip = c => {
    let ok = false
    update(s => { ok = saveChip(s, c, todayISO()) })
    setChips(cs => cs.filter(x => x !== c))
    coach(ok ? `Saved: ${chipLabel(S, c)}.` : 'That number could not be saved. Add it with Log, on Me.')
  }

  // ── Workouts
  const real = (S.routines || []).some(r => (r.ex || []).length)
  const profileNow = async () => {
    const have = useStore.getState().S.coach?.profile
    if (have) return { profile: have, answers: null }
    const r = await api('/api/setup').catch(() => null)
    return r?.state === 'done' && r.answers ? { profile: profileFromSetup(r.answers), answers: r.answers } : { profile: null, answers: null }
  }
  // Their profile and their yes are in the synced copy, and the server reads its own: it has to be there first.
  const keep = async change => { update(change); await useStore.getState().syncNow?.() }
  const start = async (fn, line) => {
    if (line) update(s => appendChat(s, { role: 'user', kind: 'text', text: line }))
    await fn()
    await refresh()
  }
  const train = async (kind, text) => {
    if (!hasConsent(useStore.getState().S)) throw Object.assign(new Error('consent'), { data: { code: 'consent', ask: { training: true, sends: [TRAINING] } } })
    // What was changed here a moment ago has to be on the server before Coach reads the plan there.
    await useStore.getState().syncNow?.()
    // A new plan on the screen: what is said is about that one.
    if (pending?.kind === 'create') return start(() => refinePlan(text), text)
    const { profile, answers } = await profileNow()
    if (!profile) { coach('First I need to know your goal, your days and your gym. It takes a minute.'); setOffer({ kind: 'intake' }); return }
    if (kind === 'plan' || !real) {
      coach(kind === 'plan' ? 'I can build you a plan. This is what I go by:' : 'You have no workout plan to change yet. I can build you one. This is what I go by:')
      setOffer({ kind: 'plan', text, profile, answers }); return
    }
    if (!useStore.getState().S.coach?.profile) await keep(s => { (s.coach = s.coach || emptyCoach()).profile = profile })
    return start(() => requestReview(text), text)
  }
  const build = async () => {
    const { profile, text } = offer
    setBusy(true); setError(null)
    try {
      await keep(s => { (s.coach = s.coach || emptyCoach()).profile = profile })
      await start(() => requestPlan({ ...profile, notes: [profile.notes, text && 'They said: ' + text].filter(Boolean).join(' ').slice(0, 600) }), 'Build me a plan from my answers.')
      if (alive.current) { setOffer(null); coach('I’m building it now. It takes about half a minute, and you can leave this screen.') }
    } catch (e) { if (alive.current && !isDeclined(e)) setError({ message: tidy(Object.assign(e, { training: true })), retry: null }) } finally { if (alive.current) setBusy(false) }
  }
  const takeBackPlan = () => { setBack(null); let ok = false; update(s => { ok = revertLast(s) }); coach(ok ? 'Your workout plan is back to how it was.' : 'There is nothing to take back.') }

  // One want at a time. `left` is what is still to do when one of them needs a yes or fails.
  const run = async wants => {
    for (let i = 0; i < wants.length; i++) {
      const w = wants[i]
      try {
        if (w.kind === 'ate') await eat({ text: w.text, photo: w.photo })
        else if (w.kind === 'diet') await askDiet(w.text)
        else if (w.kind === 'question') await answer(w.text)
        else if (w.kind === 'body') { coach(w.numbers.length > 1 ? 'Got them. Tap each one to save it for today.' : 'Got it. Tap to save it for today.'); setChips(w.numbers) }
        else if (w.kind === 'target') { coach(w.say); setOffer({ kind: 'checkin' }) }
        else if (w.kind === 'checkin') { coach('Good idea. We go through your week, your food and your weight, and then I suggest what to change.'); setOffer({ kind: 'checkin' }) }
        else await train(w.kind, w.text).catch(e => { e.training = true; throw e })
      } catch (e) { e.left = wants.slice(i); throw e }
      if (!alive.current) return
    }
  }

  // `again`: the same message once more, after a yes or a failure. It is on the screen already.
  // `wants`: what it was sorted into, when that is known.
  const send = async (msg = { text: text.trim(), photo }, again = false, wants = null) => {
    if ((!msg.text && !msg.photo) || (!again && (busy || ask))) return
    setBusy(true); setError(null); setPicking(false); setOffer(null); setChips([])
    if (!again) { setText(''); setPhoto(null); setUndo(null); setBack(null); setTurns(ts => [...ts, { role: 'me', ...msg }]) }
    try {
      if (!wants && (food || msg.photo)) wants = [{ kind: 'ate', ...msg }]
      if (!wants) {
        const open = rows.length ? 'meal' : diet ? 'diet' : pending?.kind === 'create' ? 'plan' : pending?.kind === 'review' ? 'workout' : null
        const r = await post('/api/coach/talk', { text: msg.text, open }, 60000)
        if (!alive.current) return
        if (r.crisis) return coach(r.say)
        // The meal and the diet say this themselves, where the flag comes up there.
        if (r.say && !r.wants.some(w => w.kind === 'ate' || w.kind === 'diet')) coach(r.say)
        wants = r.wants
      }
      await run(wants)
    } catch (e) {
      if (!alive.current || isDeclined(e)) return
      // The server screens every message first. When it cannot be reached the phone does.
      if (isCrisis(e) || crisisScreen(msg.text)) return coach(CRISIS_MESSAGE)
      const retry = () => send(msg, true, e.left || wants)
      if (e.data?.code === 'consent' && e.data.ask) setAsk({ ...e.data.ask, retry })
      else setError({ message: tidy(e), retry: ['text', 'photo', 'cap', 'off', 'shared'].includes(e.data?.code) ? null : retry })
    } finally { if (alive.current) setBusy(false) }
  }
  const allow = async () => {
    const { name, retry, training } = ask
    setBusy(true); setError(null)
    try {
      if (!training) await post(food ? '/api/coach/meal/consent' : '/api/coach/talk/consent', { allow: true, name })
      if (!food) {
        // The same yes for the workout part, which keeps its own: in the synced copy, and on this phone.
        await keep(s => { s.coach = { ...(s.coach || emptyCoach()), consent: { agreedAt: new Date().toISOString(), version: CONSENT_VERSION } } })
        const to = consentTarget(await disclosure().catch(() => null), coachVia())
        if (to && !to.local) await allowAi(to).catch(() => {})
      }
    } catch (e) { setBusy(false); if (e.data?.ask) setAsk({ ...e.data.ask, retry }); else { setAsk(null); setError({ message: plainError(e), retry }) } return }
    setAsk(null); retry()
  }
  const talk = async () => {
    if (hearing) return
    setHearing(true)
    try { const heard = await listen(); if (heard && alive.current) await send({ text: heard, photo }) } catch (e) { toast(e.message || 'Could not hear that') } finally { if (alive.current) setHearing(false) }
  }
  const onFile = async ev => {
    const file = ev.target.files?.[0]
    ev.target.value = ''
    setPicking(false)
    if (!file) return
    try { const url = await mealPhoto(file); if (alive.current) setPhoto(url) } catch (e) { toast(e.message) }
  }

  const edit = row => mealRowSheet({
    row,
    take: r => change(rows.map(x => (x.key === row.key ? { ...r, key: row.key, said: row.said, guessed: false, unsure: false, near: false } : x))),
    remove: () => change(rows.filter(x => x.key !== row.key)),
  })
  const missing = rows.some(r => !r.food)
  const kcal = sum(rows, 'kcal'), protein = sum(rows, 'p')
  const slotName = SLOTS.find(s => s.id === slot)?.label.toLowerCase()
  const add = async () => {
    if (busy || missing || !rows.length) return
    setBusy(true); setError(null)
    // One id until it is through, so a second tap after a lost answer never logs the meal twice.
    cid.current ||= newCid()
    try {
      const r = await post('/api/diary/meal', { date, slot, cid: cid.current, items: rows.map(x => ({ ref: x.food.id, qty: x.qty, unit: x.unit })) })
      if (!alive.current) return
      const left = date === today && r.targets?.kcal ? progress(r.totals?.kcal, r.targets.kcal) : null
      coach(`Added to ${slotName}${date === today ? '' : ', ' + fmtDate(date, true)}: ${kcalText(kcal)} kcal, ${gText(protein)} g protein.${left && !left.over && left.left > 0 ? ` ${kcalText(left.left)} kcal left today.` : ''}`)
      setUndo(r.ids ? { ids: r.ids, date } : null)
      change([])
    } catch (e) { if (alive.current) setError({ message: plainError(e, 'Could not save that'), retry: null }) } finally { if (alive.current) setBusy(false) }
  }
  const takeBackDiet = async () => { setBack(null); try { await post('/api/coach/diet/undo', {}); coach('Your diet is back to how it was.') } catch (e) { toast(plainError(e)) } }
  const takeBack = async () => {
    const u = undo
    setUndo(null)
    try { for (const id of u.ids) await post('/api/diary/food/remove', { date: u.date, id }); coach('Taken off again.') } catch (e) { toast(e.message || 'Could not undo that. Remove it on the Food screen.') }
  }

  return <div className="narrow chat meal-chat">
    <div className="chat-hdr">
      <button className="iconbtn" data-back="/home" onClick={() => nav('/home')} aria-label="Back"><Icon name="chevronLeft" /></button>
      <div className="chat-av"><Icon name="sparkles" /></div>
      <div className="grow">
        <h1>Coach</h1>
        <div className={'chat-st' + (busy || job ? ' live' : '')} role="status">{busy ? 'Thinking…' : hearing ? 'Listening…' : job ? (job.kind === 'create' ? 'Building your plan…' : 'Looking at your training…') : food ? 'Food' : 'Food, diet and workouts'}</div>
      </div>
      {!food && <button className="iconbtn" onClick={() => nav('/coach/workouts')} aria-label="Workout history and reviews"><Icon name="history" /></button>}
    </div>

    <div className="msgs">
      {turns.map((m, i) => <div key={i} className={'msg ' + (m.role === 'me' ? 'user' : 'coach')}><div className="bub">
        {m.photo && <img className="meal-shot" src={m.photo} alt="Your photo" onLoad={() => end.current?.scrollIntoView?.({ block: 'end' })} />}
        {m.text && <div>{m.text}</div>}
      </div></div>)}

      {undo && !busy && <button type="button" className="qchip meal-undo" onClick={takeBack}>Undo</button>}
      {!undo && !busy && back === 'diet' && <button type="button" className="qchip meal-undo" onClick={takeBackDiet}>Undo</button>}
      {!undo && !busy && back === 'plan' && canRevert(S) && <button type="button" className="qchip meal-undo" onClick={takeBackPlan}>Undo</button>}

      {!food && turns.length === 1 && !pending && !job && <div className="talk-start">
        <button type="button" className="qchip" onClick={() => send({ text: 'How am I doing?' }, false, [{ kind: 'question', text: 'How am I doing?' }])}>How am I doing?</button>
        {START.map(([w, line]) => <button key={w} type="button" className="qchip" onClick={() => coach(line)}>{w}</button>)}
        <button type="button" className="qchip" onClick={() => coach(real ? 'What should change? For example: my shoulder hurts, or make Friday shorter. I can also build you a new plan.' : 'Say “build me a plan”, or tell me what you want from your training.')}>Change my workouts</button>
        <button type="button" className="qchip" onClick={() => nav('/coach/checkin')}>Weekly check-in</button>
      </div>}

      {chips.length > 0 && !busy && <div className="talk-start">{chips.map(c => <button key={c.kind} type="button" className="qchip" onClick={() => keepChip(c)}>Save {chipLabel(S, c)}</button>)}</div>}

      {offer && !busy && <div className="talk-offer">
        {offer.kind === 'plan' && <>
          <ul>{(offer.answers ? setupLines(offer.answers) : [`${offer.profile.daysPerWeek} days a week, ${offer.profile.sessionMin} minutes`, offer.profile.limitations || null].filter(Boolean)).map(l => <li key={l}>{l}</li>)}</ul>
          {offer.answers && setupCare(offer.answers) && <p>{setupCare(offer.answers)}</p>}
          <Button variant="primary" onClick={build}>Build my plan</Button>
          <Button variant="ghost" onClick={() => { update(s => { (s.coach = s.coach || emptyCoach()).profile = offer.profile }); nav('/coach/intake?edit=1') }}>Change my answers</Button>
        </>}
        {offer.kind === 'checkin' && <Button variant="primary" onClick={() => nav('/coach/checkin')}>Start the check-in</Button>}
        {offer.kind === 'intake' && <Button variant="primary" onClick={() => nav('/coach/intake')}>Answer a few questions</Button>}
      </div>}

      {rows.length > 0 && <section className="meal" aria-label="What I have so far">
        <ul>{rows.map(r => <li key={r.key}><button type="button" onClick={() => edit(r)} disabled={busy}
          aria-label={r.food ? `${r.food.name}, ${amountText({ ...r, unitName: r.food.serving?.unit })}, ${kcalText(r.kcal)} calories. Change` : `${r.said}, not in the food list. Choose a food`}>
          <span><b>{r.food ? r.food.name : r.said}</b>
            <small>{r.food ? (r.guessed ? 'about ' : '') + amountText({ ...r, unitName: r.food.serving?.unit }) + (r.near ? ', closest to ' + r.said.toLowerCase() : r.unsure ? ', is this right?' : '') : 'Tap to choose'}</small>
            {r.food?.may?.length > 0 && <small className="food-may">May contain {r.food.may.join(', ')}</small>}</span>
          <span>{r.food ? kcalText(r.kcal) : ''}</span>
        </button></li>)}</ul>
        <p>{kcalText(kcal)} kcal, {gText(protein)} g protein</p>
        <Segmented options={SLOT_OPTIONS} value={slot} onChange={v => { cid.current = null; setSlot(v) }} />
        {date !== today && <button type="button" className="meal-day" onClick={() => { cid.current = null; setDate(today) }}>For {fmtDate(date, true)}. Change to today</button>}
        <Button variant="primary" disabled={busy || missing} onClick={add}>Add to {slotName}</Button>
      </section>}

      {diet && <section className="meal" aria-label="The change to my diet">
        <ul>{diet.rows.map((x, i) => { const w = stepText(x); return <li key={i} className="meal-row">
          <span><b>{w.title}</b><small>{w.line}</small>{x.may?.length > 0 && <small className="food-may">May contain {x.may.join(', ')}</small>}</span>
          {!diet.quiet && <span>{x.kcal > 0 ? '+' : x.kcal < 0 ? '−' : ''}{kcalText(Math.abs(x.kcal))}</span>}
        </li> })}</ul>
        {!diet.quiet && <p>{kcalText(diet.before.kcal)} → <b>{kcalText(diet.after.kcal)}</b> calories a day, {gText(diet.before.p)} → <b>{gText(diet.after.p)} g</b> protein.
          {diet.target && <small>Your target is {kcalText(diet.target.kcal)} calories{diet.target.p ? ` and ${gText(diet.target.p)} g protein` : ''}.</small>}</p>}
        <Button variant="primary" disabled={busy} onClick={changeDiet}>Change my diet</Button>
        <Button variant="ghost" disabled={busy} onClick={() => { setDiet(null); coach('Okay, your diet stays as it is.') }}>Leave it</Button>
      </section>}

      {!food && pending && !job && <div className="talk-card"><Proposal pending={pending} S={S} refresh={refresh} /></div>}

      {ask && !food && <div className="msg coach"><div className="bub">
        <div style={{ fontWeight: 600 }}>{ask.training ? 'Let the AI see your training?' : `Let ${ask.name} read what you tell me?`}</div>
        <p style={{ margin: '6px 0' }}>{ask.training ? 'For anything about workouts, your server sends the same AI company:' : `An AI outside Fitrix works out what you mean. Depending on what you ask, your server sends ${ask.name}:`}</p>
        <ul style={{ margin: '6px 0', paddingInlineStart: 18 }}>{(ask.sends || []).map(l => <li key={l}>{l}</li>)}</ul>
        <p className="small dim" style={{ margin: '6px 0' }}>Not sent: your name, your progress photos or your health answers. Fitrix does not keep the photo of a meal.{' '}
          {ask.training ? '' : ask.noTraining ? `${ask.name} is told to use only AI companies whose policy is not to keep or train on it. ` : `${ask.name} handles it under its own privacy terms. `}
          You can take this back in Settings, Data & backup.</p>
        <Button variant="primary" onClick={allow} disabled={busy}>Allow</Button>
        <div style={{ height: 6 }} />
        <Button variant="ghost" disabled={busy} onClick={() => { setAsk(null); coach('No problem. Nothing was sent.') }}>Not now</Button>
      </div></div>}
      {ask && food && <div className="msg coach"><div className="bub">
        <div style={{ fontWeight: 600 }}>Let {ask.name} read your meals?</div>
        <p style={{ margin: '6px 0' }}>An AI outside Fitrix works out which foods you mean. For each message, your server sends {ask.name}:</p>
        <ul style={{ margin: '6px 0', paddingInlineStart: 18 }}>{(ask.sends || []).map(l => <li key={l}>{l}</li>)}</ul>
        <p className="small dim" style={{ margin: '6px 0' }}>Not sent: your name, weight, goals, targets, or anything you logged before. Fitrix does not keep the photo.{' '}
          {ask.noTraining ? `${ask.name} is told to use only AI companies whose policy is not to keep or train on it.` : `${ask.name} handles it under its own privacy terms.`}{' '}
          You can take this back in Settings, Data & backup.</p>
        <Button variant="primary" onClick={allow} disabled={busy}>Allow</Button>
        <div style={{ height: 6 }} />
        <Button variant="ghost" disabled={busy} onClick={() => { setAsk(null); coach('No problem. You can still add food by searching.') }}>Not now</Button>
      </div></div>}
      {(busy || job) && <div className="msg coach"><div className="bub"><span className="dim">{job && !busy ? `Working on it… ${job.kind === 'ask' ? '' : 'about ' + (Math.max(30, Math.round((estimateMs(S) || 30000) / 10000) * 10)) + ' seconds'}` : '…'}</span></div></div>}
      {error && <div className="msg coach" role="alert"><div className="bub err">
        <div>{error.message}</div>
        {error.retry && <><div style={{ height: 6 }} /><Button size="sm" onClick={error.retry} disabled={busy}>Try again</Button></>}
      </div></div>}
      <div ref={end} className="meal-end" />
    </div>

    <div className="composer">
      {picking && <div className="meal-pick">
        <button type="button" className="qchip" onClick={() => camera.current?.click()}>Take a photo</button>
        <button type="button" className="qchip" onClick={() => album.current?.click()}>Choose a photo</button>
      </div>}
      {photo && <div className="meal-ready"><img src={photo} alt="Photo to send" /><button type="button" className="iconbtn" aria-label="Remove the photo" onClick={() => setPhoto(null)}><Icon name="xmark" /></button></div>}
      <div className="composer-in">
        <button className="send meal-quiet" onClick={() => setPicking(p => !p)} disabled={busy || !!ask} aria-label="Photo" aria-expanded={picking}><Icon name="camera" /></button>
        <TextArea rows={1} value={text} onChange={e => setText(e.target.value)} placeholder={rows.length || diet || pending?.kind === 'create' ? 'Change something?' : photo ? 'Add a word, or just send' : food ? '2 rotis and dal' : 'Tell Coach anything'} maxLength={1000} disabled={busy}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } }} />
        {mic && <button className="send meal-quiet" onClick={talk} disabled={busy || hearing || !!ask} aria-label="Speak"><Icon name="mic" /></button>}
        <button className="send" onClick={() => send()} disabled={(!text.trim() && !photo) || busy || !!ask} aria-label="Send"><Icon name="arrowUp" /></button>
      </div>
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={onFile} />
      <input ref={album} type="file" accept="image/*" hidden onChange={onFile} />
    </div>
  </div>
}
