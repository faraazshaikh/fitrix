// Train: today's workout and one button. The week is a row of dots that opens the plan. English only.
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { effectiveRoutines, effectiveRoutineIds, nextTrainingDay } from '../lib/history.js'
import { queueOf } from '../lib/queue.js'
import { todayISO, isoOf, weekStartOf, weekDayOffset, DAYN } from '../lib/format.js'
import { startFlow, starterPlanSheet } from '../sheets.jsx'
import Elapsed from '../components/Elapsed.jsx'

const same = (w, ids) => { const had = Array.isArray(w.routineIds) ? w.routineIds : [w.routineId]; return had.length === ids.length && ids.every(id => had.includes(id)) }

/** How long this session usually takes, from the last times it was done: minutes, or null. */
export function usualMinutes(workouts, ids) {
  const mins = (workouts || []).filter(w => same(w, ids) && w.start > 0 && w.end > w.start).slice(-5).map(w => (w.end - w.start) / 60000).filter(m => m >= 5 && m <= 240).sort((a, b) => a - b)
  return mins.length ? Math.max(5, Math.round(mins[Math.floor(mins.length / 2)] / 5) * 5) : null
}

/** The seven days of this week: done, today, planned or free. */
export function weekDots(S, today = todayISO()) {
  const now = new Date(today + 'T12:00:00'), first = new Date(now)
  first.setDate(now.getDate() - weekDayOffset(now.getDay(), weekStartOf(S)))
  const done = new Set(S.workouts.map(w => w.d)), queue = !!queueOf(S)
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(first); d.setDate(first.getDate() + i)
    const iso = isoOf(d)
    return { iso, name: DAYN[d.getDay()], today: iso === today, done: done.has(iso),
      // A rotation has no weekdays of its own: only today's session is known.
      planned: iso >= today && (!queue || iso === today) && effectiveRoutineIds(S, iso).length > 0 }
  })
}

export default function Train() {
  const nav = useNavigate()
  const S = useStore(s => s.S)
  const today = todayISO()
  const plan = effectiveRoutines(S, today)
  const ids = effectiveRoutineIds(S, today)
  const active = S.active
  const editing = !!active?.editingWorkoutId
  const logged = S.workouts.filter(w => w.d === today)
  const queued = queueOf(S)?.ids || []
  const covered = plan.every(r => !queued.includes(r.id) && logged.some(w => (Array.isArray(w.routineIds) ? w.routineIds : [w.routineId]).includes(r.id)))
  const done = covered ? logged.at(-1) : null
  const next = !active && !plan.length ? nextTrainingDay(S, today) : null
  const count = plan.reduce((n, r) => n + (r.ex?.length || 0), 0)
  const minutes = usualMinutes(S.workouts, ids)
  // Routines nobody has put an exercise in yet are no plan either, unless one is set for today.
  const none = !S.routines.length || (!plan.length && !S.routines.some(r => r.ex?.length))

  const go = () => nav('/workout')
  const view = active ? { title: active.name || 'Workout', note: editing ? 'You are editing this workout' : <>Running for <Elapsed start={active.start} /></>, action: editing ? 'Keep editing' : 'Resume', run: go }
    : done ? { title: 'Done', note: done.name || 'Today\'s workout is logged', action: 'Train again', run: go }
      : none ? { title: 'No plan yet', note: 'Load a ready-made plan, or build your own.', action: 'Choose a plan', run: starterPlanSheet }
        : plan.length && count ? { title: plan.map(r => r.name).join(' + '), note: `${count} ${count === 1 ? 'exercise' : 'exercises'}${minutes ? ', about ' + minutes + ' minutes' : ''}`, action: 'Start', run: () => startFlow(ids) }
          : plan.length ? { title: plan.map(r => r.name).join(' + '), note: 'No exercises in it yet', action: 'Add exercises', run: () => nav('/plan') }
            : { title: 'Rest day', note: next ? `Next: ${next.routine.name}, ${DAYN[next.weekday]}` : 'Nothing planned', action: 'Train anyway', run: go }
  const dots = weekDots(S, today)
  const did = dots.filter(d => d.done).length

  return <div className="calm">
    <div className="calm-top"><span className="calm-quiet">Today's workout</span>
      {!active && !none && <button type="button" className="calm-corner" onClick={go}>Change</button>}
      {none && <button type="button" className="calm-corner" onClick={() => nav('/plan')}>Build my own</button>}</div>
    <div className="calm-mid">
      <h1 className={'calm-title' + (view.title.length > 22 || /\S{9}/.test(view.title) ? ' long' : '')}>{view.title}</h1>
      <p className="calm-label">{view.note}</p>
      <button type="button" className="calm-week" onClick={() => nav('/plan')} aria-label={`This week: ${did} ${did === 1 ? 'workout' : 'workouts'} done. Open the plan`}>
        {dots.map(d => <span key={d.iso} className={d.today ? 'today' : ''}>{d.name[0]}<i className={d.done ? 'done' : d.planned ? 'plan' : ''} /></span>)}
      </button>
    </div>
    <button type="button" className="calm-do" onClick={view.run}>{view.action}</button>
  </div>
}
