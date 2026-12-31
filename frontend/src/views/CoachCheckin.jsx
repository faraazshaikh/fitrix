// "Talk to Coach": the weekly check-in as a conversation (api/coach-checkin-routes.js). It starts
// only when the person taps Start, any day and time. Every rule lives on the server; this screen
// shows the conversation, saves a number they said only after they tap it, and changes a target
// only on Apply.
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { api } from '../lib/api.js'
import { todayISO } from '../lib/format.js'
import { speak, hush, speechSupported } from '../lib/speech.js'
import { plainError } from '../lib/plain-error.js'
import { listen, listenSupported, listenReady } from '../lib/listen.js'
import { saveChip, chipLabel } from '../lib/checkin-chips.js'
import { crisisScreen, CRISIS_MESSAGE } from '../../../api/crisis-core.js'
import Icon from '../components/Icon.jsx'
import { Button, TextArea, Switch } from '../components/ui.jsx'

const post = (url, body, timeout) => api(url, { method: 'POST', body: JSON.stringify({ today: todayISO(), ...body }), ...(timeout ? { timeout } : {}) })
const GOALS = [['recomp', 'Recomposition'], ['lose', 'Lose fat'], ['gain', 'Gain muscle'], ['maintain', 'Maintain']]
const VOICE_KEY = 'fitrix_coach_voice'

export default function CoachCheckin() {
  const nav = useNavigate()
  const S = useStore(s => s.S)
  const update = useStore(s => s.update)
  const toast = useUI(s => s.toast)
  const [goal, setGoal] = useState(undefined)   // undefined: not loaded yet
  const [convo, setConvo] = useState(null)
  const [moves, setMoves] = useState([])
  const [protein, setProtein] = useState(null)
  const [chips, setChips] = useState([])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)      // { message, code }
  const [quick, setQuick] = useState(null)      // the 60-second form: { rating, note }
  const [voice, setVoice] = useState(() => { try { return localStorage.getItem(VOICE_KEY) === '1' } catch { return false } })
  const [hearing, setHearing] = useState(false)
  const [mic, setMic] = useState(listenSupported)
  const [ask, setAsk] = useState(null)          // the go-ahead the server wants: { name, noTraining, sends, retry }
  const end = useRef(null)
  const sendRef = useRef(null)

  useEffect(() => {
    api('/api/diary/brain?today=' + todayISO()).then(b => setGoal(b.goal || null)).catch(() => setGoal(null))
    let on = true
    listenReady().then(v => { if (on) setMic(v) }).catch(() => {})
    return () => { on = false; hush() }
  }, [])
  useEffect(() => { end.current?.scrollIntoView?.({ block: 'end' }) }, [convo, busy])

  const say = line => { if (voice && line) speak(line, { queue: false }) }
  const take = (r, { spoken = true } = {}) => {
    if (r.convo) setConvo(r.convo)
    // An answer with no conversation is still an answer: never leave what Coach said off the screen.
    else if (r.say) setConvo(c => ({ applied: [], topics: {}, verdict: null, ...c, status: r.done ? 'done' : c?.status || 'done', turns: [...(c?.turns || []), { role: 'coach', text: r.say }] }))
    if (r.moves) setMoves(r.moves)
    if ('protein' in r) setProtein(r.protein)
    setChips(r.numbers || [])
    if (spoken) say(r.say || (r.convo && r.convo.turns.at(-1)?.text))
  }
  // The server screens every message first. When it cannot be reached the phone does, so the
  // helplines come up with no connection too.
  const inDanger = words => { if (!crisisScreen(words)) return false; setText(''); setQuick(null); take({ say: CRISIS_MESSAGE, done: true }); return true }
  // `retry` is what to do again after a yes.
  const fail = (e, retry) => (e.data?.code === 'consent' && e.data.ask ? setAsk({ ...e.data.ask, retry }) : setError({ message: plainError(e), code: e.data?.code || e.code }))
  const allow = async () => {
    const { name, retry } = ask
    setBusy(true); setError(null)
    try { await post('/api/coach/checkin/consent', { allow: true, name }) } catch (e) { setAsk(null); setBusy(false); return fail(e, retry) }
    setAsk(null); setBusy(false); retry?.()
  }

  const pickGoal = async g => {
    try { await post('/api/diary/goal', { goal: g }); setGoal(g) } catch (e) { fail(e) }
  }
  const start = async () => {
    setBusy(true); setError(null)
    try { take(await post('/api/coach/checkin/start', {})) } catch (e) { fail(e, start) } finally { setBusy(false) }
  }
  const send = async (words = text, again = false) => {
    const msg = String(words || '').trim()
    if (!msg || !convo || (!again && (busy || ask))) return
    hush()
    setText(''); setBusy(true); setError(null)
    setConvo(c => ({ ...c, turns: [...c.turns, { role: 'me', text: msg }] }))
    try { take(await post('/api/coach/checkin/turn', { id: convo.id, text: msg }, 150000)) } catch (e) { if (!inDanger(msg)) { setConvo(c => ({ ...c, turns: c.turns.slice(0, -1) })); fail(e, () => sendRef.current(msg, true)); setText(msg) } } finally { setBusy(false) }
  }
  sendRef.current = send
  const talk = async () => {
    if (hearing) return
    hush(); setHearing(true)
    try { const heard = await listen(); if (heard) await send(heard) } catch (e) { toast(e.message || 'Could not hear that') } finally { setHearing(false) }
  }
  const apply = async kind => {
    try {
      const r = await post('/api/coach/checkin/apply', { id: convo.id, kind })
      toast(kind === 'kcal' ? `Calorie target is now ${r.applied.to} kcal` : `Protein target is now ${r.applied.to} g`)
      setConvo(c => ({ ...c, applied: [...(c.applied || []), r.applied] }))
    } catch (e) { toast(e.message) }
  }
  const keep = chip => {
    let ok = false
    update(s => { ok = saveChip(s, chip, todayISO()) })
    toast(ok ? 'Saved' : 'Could not save that')
    setChips(cs => cs.filter(c => c !== chip))
  }
  const sendQuick = async () => {
    setBusy(true); setError(null)
    try { const r = await post('/api/coach/checkin/quick', { rating: quick.rating || undefined, note: quick.note || '' }); setQuick(null); take(r, { spoken: false }) } catch (e) { if (!inDanger(quick.note)) fail(e) } finally { setBusy(false) }
  }
  const toggleVoice = on => { setVoice(on); try { localStorage.setItem(VOICE_KEY, on ? '1' : '0') } catch { /* private mode */ } if (!on) hush() }

  const v = convo?.verdict
  const kcalMove = v && v.move ? moves.find(m => m.kcal === v.move) : null
  const applied = kind => (convo?.applied || []).some(a => a.kind === kind)
  const done = convo && convo.status !== 'open'
  const aiOff = error && ['off', 'provider', 'consent', 'shared'].includes(error.code)

  return <div className="narrow chat">
    <div className="chat-hdr">
      <button className="iconbtn" data-back="/me" onClick={() => nav('/me')} aria-label="Back"><Icon name="chevronLeft" /></button>
      <div className="chat-av"><Icon name="sparkles" /></div>
      <div className="grow">
        <h1>Coach</h1>
        <div className={'chat-st' + (busy ? ' live' : '')}>{busy ? 'Thinking…' : hearing ? 'Listening…' : 'Weekly check-in'}</div>
      </div>
      {speechSupported() && <label className="row-inline small" aria-label="Read replies aloud"><Icon name="speaker" /><Switch checked={voice} onChange={toggleVoice} /></label>}
    </div>

    <div className="msgs">
      {goal === null && <Bubble role="coach">
        <div>First, what are you working towards?</div>
        <div className="chips-row" style={{ marginTop: 8 }}>
          {GOALS.map(([g, label]) => <button key={g} className="qchip" onClick={() => pickGoal(g)}>{label}</button>)}
        </div>
      </Bubble>}

      {!convo && goal && !quick && !ask && <Bubble role="coach">
        <div>Ready when you are. It takes about five minutes, by voice or typing.</div>
        <div style={{ height: 10 }} />
        <Button variant="primary" onClick={start} disabled={busy}>Start check-in</Button>
        <div style={{ height: 6 }} />
        <Button variant="ghost" onClick={() => setQuick({ rating: 0, note: '' })}>Quick 60-second check-in</Button>
        <div style={{ height: 6 }} />
        <Button variant="ghost" onClick={() => nav('/coach/meal')}>Tell me what you ate</Button>
      </Bubble>}

      {quick && <Bubble role="coach">
        <div>How was your week, from 1 to 10?</div>
        <div className="chips-row" style={{ margin: '8px 0' }}>
          {[...Array(10)].map((_, i) => <button key={i} className={'qchip' + (quick.rating === i + 1 ? ' on' : '')} onClick={() => setQuick(q => ({ ...q, rating: i + 1 }))}>{i + 1}</button>)}
        </div>
        <TextArea value={quick.note} onChange={e => setQuick(q => ({ ...q, note: e.target.value }))} placeholder="Anything to add? (optional)" maxLength={600} />
        <div style={{ height: 8 }} />
        <Button variant="primary" onClick={sendQuick} disabled={busy}>Get my plan</Button>
      </Bubble>}

      {(convo?.turns || []).map((m, i) => <Bubble key={i} role={m.role === 'me' ? 'me' : 'coach'}>{m.text}</Bubble>)}

      {chips.map((c, i) => <div key={i} className="msg coach"><div className="bub">
        <div className="small dim">You said</div>
        <button className="qchip" onClick={() => keep(c)}><Icon name="checkCircle" />Save {chipLabel(S, c)}</button>
      </div></div>)}

      {v && <div className="msg coach" style={{ maxWidth: '100%', width: '100%' }}><div className="bub">
        <h3 style={{ marginTop: 0 }}>Your week</h3>
        {!!v.wins?.length && <><div className="small dim">Going well</div><ul>{v.wins.map((w, i) => <li key={i}>{w}</li>)}</ul></>}
        {!!v.changes?.length && <><div className="small dim">Change</div><ul>{v.changes.map((w, i) => <li key={i}>{w}</li>)}</ul></>}
        {v.focus && <><div className="small dim">This week's focus</div><p>{v.focus}</p></>}
        {v.question && <p className="dim">{v.question}</p>}
        {kcalMove && <Button variant="primary" onClick={() => apply('kcal')} disabled={applied('kcal')}>
          {applied('kcal') ? 'Calories updated' : `Apply: ${kcalMove.kcal > 0 ? '+' : ''}${kcalMove.kcal} kcal, to ${kcalMove.to}`}
        </Button>}
        {protein?.move && <><div style={{ height: 6 }} /><Button onClick={() => apply('protein')} disabled={applied('protein')}>
          {applied('protein') ? 'Protein updated' : `Apply: protein to ${protein.move} g`}
        </Button></>}
        {(applied('kcal') || applied('protein')) && <><div style={{ height: 6 }} /><Button variant="ghost" onClick={() => nav('/diet')}>What changes in my diet</Button></>}
        {v.byCode && <div className="small dim" style={{ marginTop: 8 }}>Worked out from your logs.</div>}
      </div></div>}

      {ask && <Bubble role="coach">
        <div style={{ fontWeight: 600 }}>Talk to {ask.name}?</div>
        <p style={{ margin: '6px 0' }}>Coach's questions are written by an AI outside Fitrix. For each answer, your server sends {ask.name}:</p>
        <ul style={{ margin: '6px 0', paddingInlineStart: 18 }}>{(ask.sends || []).map(l => <li key={l}>{l}</li>)}</ul>
        <p className="small dim" style={{ margin: '6px 0' }}>Not sent: your name, email, photos and body measurements other than your waist.{' '}
          {ask.noTraining ? `${ask.name} is told to use only AI companies whose policy is not to keep or train on it. If there is none, Coach does without the AI.` : `${ask.name} handles it under its own privacy terms.`}{' '}
          You can take this back in Settings, Data & backup.</p>
        <Button variant="primary" onClick={allow} disabled={busy}>Allow</Button>
        <div style={{ height: 6 }} />
        <Button variant="ghost" disabled={busy} onClick={() => { setAsk(null); setConvo(null); setQuick({ rating: 0, note: '' }) }}>Not now, use the quick check-in</Button>
      </Bubble>}
      {busy && <Bubble role="coach"><span className="dim">…</span></Bubble>}
      {error && <Bubble role="coach" kind="error">
        <div>{error.message}</div>
        {aiOff && !quick && <><div style={{ height: 6 }} /><Button onClick={() => { setError(null); setQuick({ rating: 0, note: '' }) }}>Use the quick check-in</Button></>}
      </Bubble>}
      <div ref={end} />
    </div>

    {convo && !done && <div className="composer">
      <div className="composer-in">
        <TextArea value={text} onChange={e => setText(e.target.value)} placeholder="Type, or tap the mic" maxLength={1000} disabled={busy}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } }} />
        {mic && <button className="send" onClick={talk} disabled={busy || hearing || !!ask} aria-label="Speak"><Icon name="mic" /></button>}
        <button className="send" onClick={() => send()} disabled={!text.trim() || busy || !!ask} aria-label="Send"><Icon name="arrowUp" /></button>
      </div>
      <div className="composer-cap">Say “that’s all” to finish early.</div>
    </div>}
  </div>
}

function Bubble({ role, kind, children }) {
  return <div className={'msg ' + (role === 'me' ? 'user' : role)}><div className={'bub' + (kind === 'error' ? ' err' : '')}>{children}</div></div>
}
