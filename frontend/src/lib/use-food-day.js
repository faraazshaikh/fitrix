// One day of the food diary, for the screens that show it (views/Today.jsx, views/Food.jsx): from the
// server, or from this phone while the server cannot be reached, with whatever is still waiting to be
// sent added in (lib/food-queue.js). A day is only ever shown under its own title.
import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { api } from './api.js'
import { flush, keepDay, keptDay, log, noAnswer, waiting, withWaiting } from './food-queue.js'

const SLOW_MS = 1500   // an answer that takes longer: what this phone keeps shows meanwhile

// The server refuses this device, or a phone has lost its pairing. The bar on top says so and has the
// button (SyncBanner); the day goes on from the phone, as it does without a connection.
const shutOut = e => e?.status === 401 || e?.code === 'not-paired'
// The day as this phone last saw it, when it is that very day.
const known = (uid, day) => { const d = keptDay(uid, day); return d.partial ? null : { date: day, d } }

// What to say about a day that is this phone's and not the server's. `bar`: the bar on top already says
// what is wrong with the connection, and one line about it is enough.
const noteFor = (away, partial, bar) => (!away ? '' : away === 'slow' ? 'Waiting for your server.' : [
  !bar && (away === 'link' ? 'What you add is kept on this phone until it is connected to your server again.' : 'No connection. What you add is kept on this phone and sent later.'),
  partial && 'What you logged before for this day shows again once there is a connection.',
].filter(Boolean).join(' '))

export function useFoodDay(date) {
  const user = useStore(s => s.user)
  // Moves each time this device has just agreed with the server, every half minute while it can.
  const contact = useStore(s => (s.sync?.status === 'ok' || s.sync?.status === 'pending' ? s.sync.lastSynced || 1 : 0))
  const bar = useStore(s => s.S?.connStatus !== false && /^(offline|auth|error|held)$/.test(s.sync?.status || ''))
  const toast = useUI(s => s.toast)
  const [got, setGot] = useState(() => (user ? known(user.id, date) : null))   // { date, d, fresh }: fresh once the server itself said it
  // Why the day shown is this phone's: 'slow' (no answer yet), 'offline', 'link' (shut out); null otherwise.
  const [away, setAway] = useState(null)
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const want = useRef(date); want.current = date
  const d = got?.date === date ? withWaiting(got.d, waiting(user?.id), date) : null

  const load = async (day = date) => {
    const uid = user.id
    const own = why => { setGot(g => (g?.date === day ? g : { date: day, d: keptDay(uid, day) })); setErr(null); setAway(why) }
    const slow = setTimeout(() => { if (want.current === day && !known(uid, day)) own('slow') }, SLOW_MS)
    try {
      if (waiting(uid).length) for (const x of await flush(uid)) toast('Could not save ' + (x.show?.name || 'something you logged offline') + ': ' + x.message)
      const r = await api('/api/diary/day?date=' + day)
      keepDay(uid, day, r)
      if (want.current === day) { setGot({ date: day, d: r, fresh: true }); setErr(null); setAway(null) }
    } catch (e) {
      if (want.current !== day) return
      if (shutOut(e)) own('link')
      else if (noAnswer(e) && !e.data?.code) own('offline')
      else setErr(e.message || 'Could not load')
    } finally { clearTimeout(slow) }
  }
  useEffect(() => { if (!user) return; setGot(g => (g?.date === date ? g : known(user.id, date) || g)); load(date) }, [user?.id, date])
  // The server answers again, whatever was wrong: so does the day.
  useEffect(() => { if (user && contact && (away || err)) load(want.current) }, [contact])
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
      if (r.waiting) setAway(a => a || 'offline')
      else if (r.water == null) load()
      else setGot(g => (g?.date === date ? { ...g, d: { ...g.d, water: r.water } } : g))
      return true
    } catch (e) { toast(e.message || 'Could not save'); return false } finally { setBusy(false) }
  }
  return { user, d, fresh: !!d && !!got.fresh, err, note: noteFor(away, got?.date === date && got.d?.partial, bar), busy, load, water }
}
