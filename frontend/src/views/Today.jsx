// Today: one number, what is left to eat, and one button. Everything else about the day is a tap on
// the number away (views/Food.jsx). The diary lives on the person's server, so without one the first
// screen is Train instead (App.jsx). English only.
import { useNavigate } from 'react-router-dom'
import { useUI } from '../store/useUI.js'
import { todayISO } from '../lib/format.js'
import { slotFor, progress, kcalText, gText } from '../lib/food-diary.js'
import { useFoodDay } from '../lib/use-food-day.js'
import { foodAddSheet, TargetsSheet } from '../components/FoodSheets.jsx'
import NotificationBell from '../components/NotificationBell.jsx'
import AndroidAppBanner from '../components/AndroidAppBanner.jsx'

export default function Today() {
  const nav = useNavigate()
  const openSheet = useUI(s => s.openSheet)
  const date = todayISO()
  const { d, err, away, load } = useFoodDay(date)
  const eaten = d?.totals || { kcal: 0, p: 0 }
  const goal = d?.targets || {}
  const kcal = progress(eaten.kcal, goal.kcal)
  const protein = progress(eaten.p, goal.p)
  const number = !d ? '' : goal.kcal ? kcalText(Math.abs(kcal.left)) : kcalText(eaten.kcal)
  const label = !d ? '' : !goal.kcal ? 'calories eaten' : kcal.over ? 'calories over' : 'calories left'
  const targets = () => openSheet(close => <TargetsSheet current={d.targetsFrom ? goal : null} from={d.targetsFrom} done={() => load()} close={close} />)

  return <div className="calm">
    <div className="calm-top"><h1 className="calm-quiet">{new Date().toLocaleDateString('en-GB', { weekday: 'long' })}</h1><NotificationBell /></div>
    <AndroidAppBanner />
    <div className="calm-mid">
      {err ? <div role="alert"><div className="calm-title">Could not load today</div><p className="calm-note">{err}</p><button type="button" className="calm-link" onClick={() => load()}>Try again</button></div>
        : <>
          <button type="button" className="calm-open" onClick={() => nav('/food')} aria-label={d ? `${number} ${label}. Open today's food` : "Today's food"}>
            <span className="calm-num">{number || '\u00a0'}</span>
            <span className="calm-label">{label || '\u00a0'}</span>
            <span className="calm-line" aria-hidden="true"><span style={{ width: (goal.kcal ? kcal.pct : 0) + '%' }} /></span>
          </button>
          {d && (goal.kcal || goal.p
            ? goal.p > 0 && <p className="calm-note">{protein.left > 0 ? gText(protein.left) + ' g protein to go' : 'Protein done'}</p>
            : <button type="button" className="calm-link" onClick={targets}>Set your targets</button>)}
          {away && <p className="calm-note" role="status">No connection. What you add is kept on this phone and sent later.</p>}
        </>}
    </div>
    <button type="button" className="calm-do" disabled={!!err} onClick={() => foodAddSheet({ date, slot: slotFor(new Date().getHours()), done: () => load() })}>Add food</button>
  </div>
}
