// "What did you eat?": tell Coach a meal by typing, talking or a photo. It answers with a list from the food
// list (api/coach-meal.js), the person checks it and taps Add. Nothing is logged before that tap, and the
// calories are never the AI's. English only, like the rest of the Fitrix screens.
import { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useUI } from '../store/useUI.js'
import { api } from '../lib/api.js'
import { todayISO, fmtDate } from '../lib/format.js'
import { listen, listenSupported, listenReady } from '../lib/listen.js'
import { mealPhoto } from '../lib/meal-photo.js'
import { newCid } from '../lib/food-queue.js'
import { plainError } from '../lib/plain-error.js'
import { SLOTS, slotFor, amountText, kcalText, gText, progress, shiftDay } from '../lib/food-diary.js'
import { crisisScreen, CRISIS_MESSAGE } from '../../../api/crisis-core.js'
import { mealRowSheet } from '../components/FoodSheets.jsx'
import Icon from '../components/Icon.jsx'
import { Button, TextArea, Segmented } from '../components/ui.jsx'

const post = (url, body, timeout) => api(url, { method: 'POST', body: JSON.stringify(body), ...(timeout ? { timeout } : {}) })
const SLOT_OPTIONS = SLOTS.map(s => ({ value: s.id, label: s.label }))
const HELLO = 'What did you eat? Type it, say it, or take a photo.'
const sum = (rows, k) => rows.reduce((t, r) => t + (Number(r[k]) || 0), 0)

export default function CoachMeal() {
  const nav = useNavigate()
  const toast = useUI(s => s.toast)
  const today = todayISO()
  const asked = useSearchParams()[0].get('d')
  const [date, setDate] = useState(/^\d{4}-\d{2}-\d{2}$/.test(asked || '') && asked <= today ? asked : today)
  const [slot, setSlot] = useState(() => slotFor(new Date().getHours()))
  const [turns, setTurns] = useState([{ role: 'coach', text: HELLO }])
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
  useEffect(() => { end.current?.scrollIntoView?.({ block: 'end' }) }, [turns, rows, busy, ask, photo])

  const coach = line => setTurns(ts => [...ts, { role: 'coach', text: line }])
  const change = next => { cid.current = null; setRows(next) }

  // `again`: the same message once more, after a yes or a failure. It is on the screen already.
  const send = async (msg = { text: text.trim(), photo }, again = false) => {
    if ((!msg.text && !msg.photo) || (!again && (busy || ask))) return
    setBusy(true); setError(null); setPicking(false)
    if (!again) { setText(''); setPhoto(null); setUndo(null); setTurns(ts => [...ts, { role: 'me', ...msg }]) }
    try {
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
    } catch (e) {
      if (!alive.current) return
      // The server screens every message first. When it cannot be reached the phone does.
      if (crisisScreen(msg.text)) return coach(CRISIS_MESSAGE)
      const retry = () => send(msg, true)
      if (e.data?.code === 'consent' && e.data.ask) setAsk({ ...e.data.ask, retry })
      else setError({ message: plainError(e), retry: ['text', 'photo', 'cap', 'off', 'shared'].includes(e.data?.code) ? null : retry })
    } finally { if (alive.current) setBusy(false) }
  }
  const allow = async () => {
    const { name, retry } = ask
    setBusy(true); setError(null)
    try { await post('/api/coach/meal/consent', { allow: true, name }) } catch (e) { setBusy(false); if (e.data?.ask) setAsk({ ...e.data.ask, retry }); else { setAsk(null); setError({ message: plainError(e), retry }) } return }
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
        <div className={'chat-st' + (busy ? ' live' : '')} role="status">{busy ? 'Thinking…' : hearing ? 'Listening…' : 'Food'}</div>
      </div>
    </div>

    <div className="msgs">
      {turns.map((m, i) => <div key={i} className={'msg ' + (m.role === 'me' ? 'user' : 'coach')}><div className="bub">
        {m.photo && <img className="meal-shot" src={m.photo} alt="Your photo" onLoad={() => end.current?.scrollIntoView?.({ block: 'end' })} />}
        {m.text && <div>{m.text}</div>}
      </div></div>)}

      {undo && !busy && <button type="button" className="qchip meal-undo" onClick={takeBack}>Undo</button>}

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

      {ask && <div className="msg coach"><div className="bub">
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
      {busy && <div className="msg coach"><div className="bub"><span className="dim">…</span></div></div>}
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
        <TextArea rows={1} value={text} onChange={e => setText(e.target.value)} placeholder={rows.length ? 'Change something?' : photo ? 'Add a word, or just send' : '2 rotis and dal'} maxLength={1000} disabled={busy}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } }} />
        {mic && <button className="send meal-quiet" onClick={talk} disabled={busy || hearing || !!ask} aria-label="Speak"><Icon name="mic" /></button>}
        <button className="send" onClick={() => send()} disabled={(!text.trim() && !photo) || busy || !!ask} aria-label="Send"><Icon name="arrowUp" /></button>
      </div>
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={onFile} />
      <input ref={album} type="file" accept="image/*" hidden onChange={onFile} />
    </div>
  </div>
}
