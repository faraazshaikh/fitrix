// The photo timeline: drag along the line, and the photo, its date and the weight around then go with it.
// One angle at a time, so front follows front. Opened from Progress photos, and from the photo on Me.
// Only ever for the person themselves: no partner or trainer screen links here. English only.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { fmtNum } from '../lib/format.js'
import { ANGLES, ANGLE_WORD, angleOf, setAngle } from '../lib/photo-angles.js'
import { RANGES, at, inRange, nearest, photosOf, weightNear, weightPath } from '../lib/photo-timeline.js'
import { mediaStore } from '../lib/media-store.js'
import { fetchToStore, mayFetch } from '../lib/media-sync.js'
import { prefetchAllowed } from '../lib/media-prefetch.js'
import { MediaView, useMediaUrl } from '../components/CustomMedia.jsx'
import Icon from '../components/Icon.jsx'
import { openPhotoView, openProgressCompare, progressPhotosOf } from './ProgressPhotos.jsx'

const W = 326, H = 72, PAD = 8
const KEEP = 'fitrix-timeline-weight'
const day = iso => new Date(iso + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
const month = iso => new Date(iso + 'T12:00:00').toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })
const readKeep = () => { try { return localStorage.getItem(KEEP) !== 'off' } catch { return true } }

/**
 * The small pictures of every photo on the line, the ones around `i` first, so a drag never waits. On a
 * connection that costs something only the three either side are fetched. { hash: url }.
 */
function useSmall(list, i) {
  const [urls, setUrls] = useState({})
  const held = useRef(new Map())
  const alive = useRef(true)
  const canFetch = useStore(s => !!(s.user && s.config?.media))
  useEffect(() => { alive.current = true; const m = held.current; return () => { alive.current = false; for (const h of m.keys()) mediaStore.release(h); m.clear() } }, [])
  useEffect(() => {
    let on = true
    const reach = prefetchAllowed() ? Infinity : 3
    const queue = list.map((p, n) => ({ f: p.m.poster || p.m, far: Math.abs(n - i) })).sort((a, b) => a.far - b.far)
      .filter(q => !held.current.has(q.f.hash))
    const one = async ({ f, far }) => {
      let url = await mediaStore.url(f.hash).catch(() => null)
      if (!url && on && canFetch && far <= reach && mayFetch(f.hash)) {
        try { await fetchToStore(f.hash, f); url = await mediaStore.url(f.hash).catch(() => null) } catch { /* no connection: it is asked for again on the next move */ }
      }
      if (!url) return
      if (!alive.current || held.current.has(f.hash)) { mediaStore.release(f.hash); return }
      held.current.set(f.hash, url); setUrls(u => ({ ...u, [f.hash]: url }))
    }
    const run = async () => { while (on && queue.length) await one(queue.shift()) }
    run(); run(); run()
    return () => { on = false }
  }, [list, i, canFetch])
  return urls
}

/** The photo itself: the small picture at once, the sharp one when the finger rests. */
function Stage({ p, small }) {
  const [rest, setRest] = useState(null)
  useEffect(() => { const id = setTimeout(() => setRest(p.m.hash), 220); return () => clearTimeout(id) }, [p.m.hash])
  const still = rest === p.m.hash
  const full = useMediaUrl(still ? p.m : null)
  const [sharp, setSharp] = useState(null)
  const [broken, setBroken] = useState({})   // a file that will not open: the other size, else the words
  const bad = u => setBroken(b => ({ ...b, [u]: true }))
  const low = small && !broken[small] ? small : null, high = still && full.url && !broken[full.url] ? full.url : null
  const label = 'Progress photo, ' + day(p.d)
  return <button type="button" className="tl-stage" aria-label={label + ', open'} onClick={() => openPhotoView(p)}>
    {low && <img src={low} alt="" draggable={false} onError={() => bad(low)} />}
    {high && <img key={high} className={sharp === high ? '' : 'wait'} src={high} alt="" draggable={false} onLoad={() => setSharp(high)} onError={() => bad(high)} />}
    {!low && !high && <span>{broken[full.url] || ['offline', 'missing'].includes(full.status) ? 'This photo is not on this device. It loads when your server can be reached.' : 'Loading…'}</span>}
  </button>
}

/** The photos without an angle, one after another: a tap says which side it is and brings the next. */
export function AngleSorter({ photos, close }) {
  const [n, setN] = useState(0)
  const p = photos[n]
  useEffect(() => { if (!p) close() }, [p])
  if (!p) return null
  const pick = a => { useStore.getState().update(s => { setAngle(s, p.m.hash, a) }); setN(n + 1) }
  return <div className="mviewer" role="dialog" aria-modal="true" aria-label="Which side is this?">
    <div className="mviewer-bar">
      <button type="button" className="iconbtn" aria-label="Close" onClick={close}><Icon name="xmark" /></button>
      <span className="mviewer-count">{n + 1} of {photos.length}, {day(p.d)}</span>
      <button type="button" className="tl-back" disabled={!n} onClick={() => setN(n - 1)}>Previous</button>
    </div>
    <div className="mviewer-stage"><MediaView key={p.key} m={p.m} cls="exmedia viewer" /></div>
    <p className="tl-ask">Which side is this?</p>
    <div className="tl-words dark">{ANGLES.map(a => <button key={a} type="button" onClick={() => pick(a)}>{ANGLE_WORD[a]}</button>)}
      <button type="button" className="skip" onClick={() => setN(n + 1)}>Skip</button></div>
  </div>
}

export default function PhotoTimeline() {
  const nav = useNavigate()
  const S = useStore(s => s.S)
  const photos = useMemo(() => progressPhotosOf(S), [S.workouts, S.dayPhotos])
  const known = useMemo(() => ANGLES.filter(a => photos.some(p => angleOf(S, p.m.hash) === a)), [photos, S.photoAngles])
  const unknown = useMemo(() => photos.filter(p => !angleOf(S, p.m.hash)), [photos, S.photoAngles])
  const [wanted, setWanted] = useState('front')
  const angle = known.includes(wanted) ? wanted : known[0] || null
  const [range, setRange] = useState('all')
  const all = useMemo(() => photosOf(S, photos, angle), [photos, angle, S.photoAngles])
  const list = useMemo(() => inRange(all, RANGES.find(r => r[0] === range)[2]), [all, range])
  // The day looked at, not its place in the list: another angle or range stays at that time.
  const [when, setWhen] = useState(null)
  const [weights, setWeights] = useState(readKeep)
  const finger = useRef(false)
  const i = list.length ? (when ? nearest(list, at(when)) : list.length - 1) : 0
  const urls = useSmall(list, i)
  const p = list[i], first = list[0]
  const line = useMemo(() => (weights && list.length > 1 ? weightPath(S.bodyweight, first.d, list.at(-1).d, W, H, PAD) : null), [weights, list, S.bodyweight])
  const top = <div className="calm-top"><button type="button" className="calm-corner" data-back="/progress-photos" onClick={() => nav('/progress-photos')}>Close</button>
    {p && <button type="button" className="calm-corner" onClick={() => { try { localStorage.setItem(KEEP, weights ? 'off' : 'on') } catch { /* for this visit only */ } setWeights(!weights) }}>{weights ? 'Hide weight' : 'Show weight'}</button>}</div>
  if (!p) return <div className="calm tl">{top}<div className="calm-mid"><h1 className="calm-title">No photos yet</h1><p className="calm-label">Add progress photos on two or more days and drag through them here.</p></div></div>

  const t0 = at(first.d), span = Math.max(1, at(list.at(-1).d) - t0)
  const pos = d => list.length < 2 ? 0.5 : (at(d) - t0) / span
  const value = Math.round(pos(p.d) * 1000)
  const now = weights ? weightNear(S.bodyweight, p.d) : null, then = weights ? weightNear(S.bodyweight, first.d) : null
  const diff = now && then && i > 0 ? Math.round((now.w - then.w) * 10) / 10 : null
  // A finger goes along the days; a key or a screen reader's step goes to the next photo.
  const move = v => {
    const n = nearest(list, t0 + v / 1000 * span)
    const to = finger.current || n !== i ? n : Math.max(0, Math.min(list.length - 1, i + Math.sign(v - value)))
    setWhen(list[to].d)
  }
  const key = e => {
    const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key]
    if (!by) return
    e.preventDefault(); setWhen(list[Math.max(0, Math.min(list.length - 1, i + by))].d)
  }
  const cx = PAD + pos(p.d) * (W - 2 * PAD), cy = line ? line.yAt(p.d) : H / 2
  const said = day(p.d) + (now ? `, ${fmtNum(now.w)} ${S.unit}` : '')

  return <div className="calm tl">
    {top}
    <Stage p={p} small={urls[(p.m.poster || p.m).hash]} />
    <div className="tl-say">
      <h1>{now ? <>{fmtNum(now.w)} <small>{S.unit}</small></> : day(p.d)}</h1>
      <p>{now && <span>{day(p.d)}</span>}{diff ? <span>{diff < 0 ? 'Down' : 'Up'} {fmtNum(Math.abs(diff))} {S.unit} since {month(first.d)}</span> : !now && <span>{i + 1} of {list.length}</span>}</p>
    </div>
    {list.length > 1 && <div className="calm-drag" data-swipe-ignore>
      <svg viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
        <path d={line ? line.path : `M${PAD} ${H / 2} L${W - PAD} ${H / 2}`} />
        <circle cx={cx.toFixed(1)} cy={cy.toFixed(1)} r="7" />
      </svg>
      <input type="range" min="0" max="1000" step="1" value={value} aria-label="Drag to see your photo on an earlier day" aria-valuetext={said}
        onPointerDown={() => { finger.current = true }} onPointerUp={() => { finger.current = false }} onPointerCancel={() => { finger.current = false }}
        onKeyDown={key} onChange={e => move(Number(e.target.value))} />
    </div>}
    {known.length > 1 && <div className="tl-words" role="group" aria-label="Angle">{known.map(a => <button key={a} type="button" aria-pressed={a === angle} onClick={() => { setWhen(p.d); setWanted(a) }}>{ANGLE_WORD[a]}</button>)}</div>}
    <div className="tl-words" role="group" aria-label="Time">{RANGES.map(([k, word]) => <button key={k} type="button" aria-pressed={k === range} onClick={() => setRange(k)}>{word}</button>)}
      {unknown.length > 0 && <button type="button" className="sort" onClick={() => useUI.getState().openSheet(close => <AngleSorter photos={unknown} close={close} />, { kind: 'viewer' })}>Sort {unknown.length}</button>}</div>
    <button type="button" className="calm-do" disabled={i === 0} onClick={() => openProgressCompare(first, p)}>Compare with the first</button>
  </div>
}
