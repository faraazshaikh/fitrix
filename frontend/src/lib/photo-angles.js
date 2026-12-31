// Which side a progress photo shows: front, side, back or the other side. Someone who takes four photos
// every week can then follow one of them through time (views/PhotoTimeline.jsx).
//
//   S.photoAngles = { '<hash>': { a: 'front', _ts }, … }
//
// Keyed by the photo's file, so it works for a photo on a workout and for one filed under a day, and
// neither of those records changes. Merged per photo by its own time, like dayPhotos (lib/sync-merge.js
// STAMPED_MAPS). It is only ever set by a tap, or by the switch in the Add photos sheet: nothing looks at
// the picture to work it out.
export const ANGLES = ['front', 'side', 'back', 'side2']
export const ANGLE_WORD = { front: 'Front', side: 'Side', back: 'Back', side2: 'Other side' }

const isMap = v => !!v && typeof v === 'object' && !Array.isArray(v)

/** The angle of the photo with this file, or null. */
export function angleOf(S, hash) {
  const e = isMap(S?.photoAngles) ? S.photoAngles[hash] : null
  return isMap(e) && ANGLES.includes(e.a) ? e.a : null
}

/** Sets (or with null clears) a photo's angle. Mutates `state`, made for useStore's update(). */
export function setAngle(state, hash, a, now = Date.now()) {
  if (!hash || (a !== null && !ANGLES.includes(a))) return false
  if (angleOf(state, hash) === a) return false
  state.photoAngles = { ...(isMap(state.photoAngles) ? state.photoAngles : {}), [hash]: a ? { a, _ts: now } : { _ts: now } }
  return true
}

/**
 * Four photos of one day, in the order they were taken, as front, side, back, other side.
 * items: [{ d, taken: 'YYYY-MM-DD HH:MM:SS' | null }]. Returns a Map item → angle holding only the days
 * with exactly four photos that all say when they were taken, at four different times.
 */
export function anglesByTime(items) {
  const days = new Map(), out = new Map()
  for (const it of items || []) days.set(it.d, [...(days.get(it.d) || []), it])
  for (const list of days.values()) {
    if (list.length !== 4 || new Set(list.map(i => i.taken || '')).size !== 4 || list.some(i => !i.taken)) continue
    ;[...list].sort((x, y) => (x.taken < y.taken ? -1 : 1)).forEach((it, n) => out.set(it, ANGLES[n]))
  }
  return out
}
