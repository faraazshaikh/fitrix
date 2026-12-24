// One day of the food diary, for the screens that show it (views/Today.jsx, views/Food.jsx): from the
// server, or from this phone while the server cannot be reached, with whatever is still waiting to be
// sent added in (lib/food-queue.js). A day is only ever shown under its own title.
import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { api } from './api.js'
import { flush, keepDay, keptDay, log, noAnswer, waiting, withWaiting } from './food-queue.js'

export function useFoodDay(date) {
  const user = useStore(s => s.user)
  const ready = useStore(s => s.ready)            // the start is over: a phone knows its server only then
  const offline = useStore(s => !!s.sync?.offline)
  const toast = useUI(s => s.toast)
  const [got, setGot] = useState(null)          // { date, d }
  const [away, setAway] = useState(false)       // the server did not answer: this day is from the phone
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const want = useRef(date); want.current = date
  const d = got?.date === date ? withWaiting(got.d, waiting(user?.id), date) : null

  const load = async (day = date) => {
    const uid = user.id
    if (waiting(uid).length) for (const x of await flush(uid)) toast('Could not save ' + (x.show?.name || 'something you logged offline') + ': ' + x.message)
    try {
      const r = await api('/api/diary/day?date=' + day)
      keepDay(uid, day, r)
      if (want.current === day) { setGot({ date: day, d: r }); setErr(null); setAway(false) }
    } catch (e) {
      if (want.current !== day) return
      if (!noAnswer(e) || e.data?.code) return setErr(e.message || 'Could not load')
      setGot({ date: day, d: keptDay(uid, day) }); setErr(null); setAway(true)
    }
  }
  // Not before the start is over: these screens are drawn from the phone's own copy at once, while the
  // phone is still reading which server it belongs to, and a request made then finds none. A start
  // that takes long (no network) shows what the phone keeps meanwhile.
  useEffect(() => {
    if (!user) return
    if (ready) { load(date); return }
    const tm = setTimeout(() => { if (want.current === date) setGot(g => (g?.date === date ? g : { date, d: keptDay(user.id, date) })) }, 1500)
    return () => clearTimeout(tm)
  }, [user?.id, date, ready])
  // The server answers again, for whatever reason: so does the day.
  useEffect(() => { if (user && ready && !offline && (away || err)) load(want.current) }, [offline])
  useEffect(() => {
    if (!user || !away) return
    const again = () => load(want.current)
    window.addEventListener('online', again)
    return () => window.removeEventListener('online', again)
  }, [user?.id, away])

  /** Adds (or takes back) `ml` of water. Whether it was kept. */
  const water = async ml => {
    if (busy) return false
    setBusy(true)
    try {
      const r = await log(user.id, '/api/diary/water', { date, ml })
      if (r.waiting) setAway(true)
      else if (r.water == null) load()
      else setGot(g => (g?.date === date ? { ...g, d: { ...g.d, water: r.water } } : g))
      return true
    } catch (e) { toast(e.message || 'Could not save'); return false } finally { setBusy(false) }
  }
  return { user, d, err, away, partial: !!got?.d?.partial, busy, load, water }
}
