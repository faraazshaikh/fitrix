// Today: one number, what is left to eat, and one button. Under it, quietly, the steps and the way to Coach. Everything else about the day is a tap on
// the number away (views/Food.jsx). The diary lives on the person's server, so without one the first
// screen is Train instead (App.jsx). English only.
import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { todayISO } from '../lib/format.js'
import { slotFor, progress, kcalText, gText } from '../lib/food-diary.js'
import { useFoodDay } from '../lib/use-food-day.js'
import { foodAddSheet } from '../components/FoodSheets.jsx'
import NotificationBell from '../components/NotificationBell.jsx'
import StepsLine from '../components/StepsLine.jsx'
import { isOn } from '../lib/modules.js'
import { coachAvailable } from '../lib/coach.js'
import AndroidAppBanner from '../components/AndroidAppBanner.jsx'

export default function Today() {
  const nav = useNavigate()
  const date = todayISO()
  const { d, fresh, err, note, load } = useFoodDay(date)
  // Someone Fitrix has not asked yet (api/setup.js): the questions come first, once. Never in the middle
  // of a workout, and only on the server's own word, not on a day this phone remembers.
  const training = useStore(s => !!s.S.active)
  const ask = fresh && d.setup === 'new' && !training
  useEffect(() => { if (ask) nav('/setup', { replace: true }) }, [ask])
  const coach = useStore(s => isOn(s.S, 'coach') && !!s.user && coachAvailable(s.config, s.user))
  const eaten = d?.totals || { kcal: 0, p: 0 }
  const goal = d?.targets || {}
  const kcal = progress(eaten.kcal, goal.kcal)
  const protein = progress(eaten.p, goal.p)
  const number = !d ? '' : goal.kcal ? kcalText(Math.abs(kcal.left)) : kcalText(eaten.kcal)
  const label = !d ? '' : !goal.kcal ? 'calories eaten' : kcal.over ? 'calories over' : 'calories left'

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
            // No target after the setup is a choice, or a doctor's matter: the Food screen can still take one.
            : d.setup !== 'done' && <button type="button" className="calm-link" onClick={() => nav('/setup')}>Set your targets</button>)}
          {note && <p className="calm-note" role="status">{note}</p>}
        </>}
      <StepsLine />
      {coach && <button type="button" className="calm-link" onClick={() => nav('/coach/checkin')}>Talk to Coach</button>}
    </div>
    <button type="button" className="calm-do" disabled={!!err} onClick={() => foodAddSheet({ date, slot: slotFor(new Date().getHours()), done: () => load(), tell: coach ? () => nav('/coach/meal') : null })}>Add food</button>
  </div>
}
