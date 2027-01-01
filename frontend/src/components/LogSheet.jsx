// Log: one button on Me for the three things a body has, weight, measurements and a photo, each with when it
// was last done. A row closes this sheet and opens its own. English only, like the screens around it.
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { fmtNum, todayISO } from '../lib/format.js'
import { bwSheet } from '../sheets.jsx'
import { measurementLogSheet } from '../views/Measurements.jsx'
import { progressPhotosOf } from '../views/ProgressPhotos.jsx'
import { Button } from './ui.jsx'

const DAY = 86400000
const at = iso => Date.parse(iso + 'T12:00:00Z')
/** When something was last done, in the words a person would use. */
export function lastText(d, today = todayISO()) {
  if (!d) return 'Not yet'
  const days = Math.round((at(today) - at(d)) / DAY)
  if (days <= 0) return 'Today'
  if (days === 1) return 'Yesterday'
  if (days < 7) return days + ' days ago'
  return new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(d.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }) })
}
const latest = list => (list || []).reduce((d, x) => (x?.d && x.d > d ? x.d : d), '') || null

function LogSheet({ close, addPhoto }) {
  const S = useStore(s => s.S)
  const today = todayISO()
  const w = S.bodyweight.at(-1), m = latest(S.measurements), p = addPhoto ? progressPhotosOf(S)[0]?.d : null
  const go = open => () => { close(); open() }
  return <>
    <h3>Log</h3>
    <div className="log-rows">
      <button type="button" onClick={go(() => bwSheet())}><span>Weight</span><small>{w ? `${fmtNum(w.w)} ${S.unit}, ${lastText(w.d, today).toLowerCase()}` : 'Not yet'}</small></button>
      {/* One set of measurements a day: today's is opened again, not refused. */}
      <button type="button" onClick={go(() => measurementLogSheet(m === today ? today : null))}><span>Measurements</span><small>{lastText(m, today)}</small></button>
      {addPhoto && <button type="button" onClick={go(addPhoto)}><span>Photo</span><small>{lastText(p, today)}</small></button>}
    </div>
    <Button variant="ghost" className="dim" onClick={close}>Cancel</Button>
  </>
}

export const logSheet = ({ addPhoto = null } = {}) => useUI.getState().openSheet(close => <LogSheet close={close} addPhoto={addPhoto} />)
