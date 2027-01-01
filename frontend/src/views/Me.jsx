// Me: the weight, its line, and one button, Log. Drag along the line and the number, the week and that
// time's progress photo go with it. Coach and Settings are two words at the top. English only.
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { fmtNum, todayISO } from '../lib/format.js'
import { isOn } from '../lib/modules.js'
import { coachAvailable } from '../lib/coach.js'
import { logSheet } from '../components/LogSheet.jsx'
import { useMediaUrl } from '../components/CustomMedia.jsx'
import { progressPhotosOf, useAddPhotos } from './ProgressPhotos.jsx'

const W = 326, H = 120, PAD = 8, DAY = 86400000
const short = iso => new Date(iso + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
const at = iso => Date.parse(iso + 'T12:00:00Z')

/** The last twelve weeks of weigh-ins, one a day, oldest first, with where each sits on the line. */
export function weightLine(bodyweight, today = todayISO()) {
  const from = at(today) - 84 * DAY, byDay = new Map()
  for (const b of bodyweight || []) if (b && Number(b.w) > 0 && at(b.d) >= from && b.d <= today) byDay.set(b.d, Number(b.w))
  const pts = [...byDay].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([d, w]) => ({ d, w }))
  if (!pts.length) return []
  const lo = Math.min(...pts.map(p => p.w)), span = Math.max(0.5, Math.max(...pts.map(p => p.w)) - lo)
  const t0 = at(pts[0].d), t = Math.max(1, at(pts.at(-1).d) - t0)
  return pts.map(p => ({ ...p, x: PAD + (at(p.d) - t0) / t * (W - 2 * PAD), y: PAD + 4 + (1 - (p.w - lo) / span) * (H - 2 * PAD - 8) }))
}

/** The photo nearest a day, at most ten days away, or null. */
export function photoNear(photos, d) {
  let best = null, gap = 10 * DAY + 1
  for (const p of photos) { const g = Math.abs(at(p.d) - at(d)); if (g < gap) { gap = g; best = p } }
  return best
}

export function whenText(d, today = todayISO()) {
  const days = Math.round((at(today) - at(d)) / DAY)
  return days <= 0 ? 'today' : days === 1 ? 'yesterday' : days < 7 ? days + ' days ago' : short(d)
}

function Photo({ p, open }) {
  const { url } = useMediaUrl(p.m)
  return url ? <button type="button" aria-label={'Progress photo, ' + short(p.d) + ', open the timeline'} onClick={open}><img className="calm-photo" src={url} alt="" draggable={false} /></button> : null
}

export default function Me() {
  const nav = useNavigate()
  const S = useStore(s => s.S)
  const user = useStore(s => s.user)
  const config = useStore(s => s.config)
  const { open, busy, canAdd, showAdd, input } = useAddPhotos()
  const line = useMemo(() => weightLine(S.bodyweight), [S.bodyweight])
  const photos = useMemo(() => (isOn(S, 'body') ? progressPhotosOf(S) : []), [S.workouts, S.dayPhotos, S.modules])
  const [pick, setPick] = useState(null)
  const i = pick == null ? line.length - 1 : Math.min(pick, line.length - 1)
  const p = line[i]
  const photo = p && photos.length ? photoNear(photos, p.d) : null
  const diff = p ? Math.round((p.w - line[0].w) * 10) / 10 : 0
  const coach = isOn(S, 'coach') && user && coachAvailable(config, user)
  const last = S.bodyweight.at(-1)
  // Dragging follows the finger along the days, not from weigh-in to weigh-in.
  const drag = v => { const x = PAD + Number(v) / 1000 * (W - 2 * PAD); setPick(line.reduce((b, q, n) => (Math.abs(q.x - x) < Math.abs(line[b].x - x) ? n : b), 0)) }

  return <div className="calm">
    <div className="calm-top">
      {coach ? <button type="button" className="calm-corner on" onClick={() => nav('/coach')}>Talk to Coach</button> : <span />}
      <button type="button" className="calm-corner" onClick={() => nav('/settings')}>Settings</button>
    </div>
    <div className="calm-mid">
      {!p ? <><h1 className="calm-title">{last ? fmtNum(last.w) + ' ' + S.unit : 'No weight yet'}</h1>
        <p className="calm-label">{last ? 'Last weighed ' + short(last.d) : 'Log your weight to start your line.'}</p></>
        : <>
          <div className="calm-pair"><div><h1 className="calm-num">{fmtNum(p.w)}</h1><p className="calm-label">{S.unit}, {whenText(p.d)}</p></div>{photo && <Photo p={photo} open={() => nav('/photo-timeline')} />}</div>
          {line.length > 1 && <div className="calm-drag">
            <svg viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
              <path d={line.map((q, n) => (n ? 'L' : 'M') + q.x.toFixed(1) + ' ' + q.y.toFixed(1)).join(' ')} />
              <circle cx={p.x} cy={p.y} r="7" />
            </svg>
            <input type="range" min="0" max="1000" step="1" value={Math.round((p.x - PAD) / (W - 2 * PAD) * 1000)} onChange={e => drag(e.target.value)}
              aria-label="Drag to see your weight on an earlier day" aria-valuetext={`${fmtNum(p.w)} ${S.unit}, ${whenText(p.d)}`} />
          </div>}
        </>}
      <button type="button" className="calm-link quiet" onClick={() => nav('/stats')}>
        {line.length > 1 && i > 0 && diff ? `${diff < 0 ? 'Down' : 'Up'} ${fmtNum(Math.abs(diff))} ${S.unit} since ${short(line[0].d)} ›` : 'See all progress ›'}</button>
    </div>
    <button type="button" className="calm-do" disabled={busy} onClick={() => logSheet({ addPhoto: isOn(S, 'body') && showAdd && canAdd ? open : null })}>{busy ? 'Adding…' : 'Log'}</button>
    {input}
  </div>
}
