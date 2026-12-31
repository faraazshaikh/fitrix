// The sums behind the photo timeline (views/PhotoTimeline.jsx): which photos are on it, where each sits on
// the line, and what someone weighed around then.
import { angleOf } from './photo-angles.js'

const DAY = 86400000
export const at = iso => Date.parse(iso + 'T12:00:00Z')
export const RANGES = [['all', 'All', 0], ['year', '1 year', 366], ['half', '6 months', 184]]

/** One photo a day, oldest first, of the angle asked for (null: the first photo of each day). */
export function photosOf(S, photos, angle) {
  const byDay = new Map()
  for (const p of photos) if ((angle === null || angleOf(S, p.m.hash) === angle) && !byDay.has(p.d)) byDay.set(p.d, p)
  return [...byDay.values()].sort((a, b) => (a.d < b.d ? -1 : 1))
}

/** The part of the list a range covers, counted back from the newest photo: after a break it still shows something. */
export function inRange(list, days) {
  if (!days || !list.length) return list
  const from = at(list.at(-1).d) - days * DAY
  return list.filter(p => at(p.d) >= from)
}

/** The index of the entry nearest a day. */
export const nearest = (list, t) => list.reduce((b, p, n) => (Math.abs(at(p.d) - t) < Math.abs(at(list[b].d) - t) ? n : b), 0)

/** The weigh-in nearest a day, at most a week away, or null. The later one of a day counts. */
export function weightNear(bodyweight, d) {
  let best = null, gap = 7 * DAY + 1
  for (const b of bodyweight || []) {
    if (!b || !(Number(b.w) > 0)) continue
    const g = Math.abs(at(b.d) - at(d))
    if (g < gap || (g === gap && b.d === best?.d)) { gap = g; best = b }
  }
  return best ? { d: best.d, w: Number(best.w) } : null
}

/** The weigh-ins between two days as an SVG path in a w x h box, or null with fewer than two. */
export function weightPath(bodyweight, from, to, w, h, pad) {
  const byDay = new Map()
  for (const b of bodyweight || []) if (b && Number(b.w) > 0 && b.d >= from && b.d <= to) byDay.set(b.d, Number(b.w))
  const pts = [...byDay].sort((a, b) => (a[0] < b[0] ? -1 : 1))
  if (pts.length < 2) return null
  const lo = Math.min(...pts.map(p => p[1])), span = Math.max(0.5, Math.max(...pts.map(p => p[1])) - lo)
  const t0 = at(from), t = Math.max(1, at(to) - t0)
  const X = d => pad + (at(d) - t0) / t * (w - 2 * pad), Y = v => pad + (1 - (v - lo) / span) * (h - 2 * pad)
  // Where the line is on a day: between two weigh-ins, straight from one to the other.
  const yAt = d => {
    const q = at(d), i = pts.findIndex(p => at(p[0]) >= q)
    if (i < 0) return Y(pts.at(-1)[1])
    if (i === 0) return Y(pts[0][1])
    const [a, b] = [pts[i - 1], pts[i]], f = (q - at(a[0])) / (at(b[0]) - at(a[0]))
    return Y(a[1] + f * (b[1] - a[1]))
  }
  return { path: pts.map((p, n) => (n ? 'L' : 'M') + X(p[0]).toFixed(1) + ' ' + Y(p[1]).toFixed(1)).join(' '), yAt }
}
