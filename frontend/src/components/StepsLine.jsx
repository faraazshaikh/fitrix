// The steps line on Today: what the phone counted so far, the goal someone set for themselves, and a tap to
// change it. The numbers come from Health Connect and stay on this phone (DailyHealth.jsx); only the goal is
// part of the profile (S.stepGoal). Nothing on the web or while that reading is off. English only.
import { useState } from 'react'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { todayISO, isoOf } from '../lib/format.js'
import { useDailyHealth } from './DailyHealth.jsx'
import { Button, Stepper } from './ui.jsx'

const n = v => Math.round(v).toLocaleString('en-GB')
/** The average of the last seven days before `today` that have steps, or null. Today is not over yet. */
export function usualSteps(daily, today = todayISO()) {
  const had = []
  for (let i = 1; i <= 7; i++) { const d = new Date(today + 'T12:00:00'); d.setDate(d.getDate() - i); const v = daily?.[isoOf(d)]?.steps; if (v > 0) had.push(v) }
  return had.length ? had.reduce((a, b) => a + b, 0) / had.length : null
}
export const stepsText = (steps, goal) => (!(goal > 0) ? `${n(steps)} steps` : steps >= goal ? `${n(steps)} steps, goal reached` : `${n(steps)} of ${n(goal)} steps`)

function GoalSheet({ usual, close }) {
  const had = useStore(s => s.S.stepGoal)
  const [goal, setGoal] = useState(had > 0 ? had : Math.max(1000, Math.round((usual || 8000) / 500) * 500))
  const save = v => { useStore.getState().update(s => { s.stepGoal = v }); close() }
  return <>
    <h3>Steps a day</h3>
    <p className="muted">{usual ? `You walked about ${n(usual)} a day over the last week.` : 'Pick a number you can reach on most days.'}</p>
    <div style={{ display: 'flex', justifyContent: 'center', margin: '18px 0' }}>
      <Stepper value={goal} step={500} min={1000} max={40000} decimal={false} onChange={setGoal} ariaLabel="Steps a day" /></div>
    <Button variant="primary" onClick={() => save(goal)}>Save</Button>
    {had > 0 && <><div style={{ height: 8 }} /><Button variant="ghost" onClick={() => save(null)}>No goal</Button></>}
  </>
}

export default function StepsLine() {
  const daily = useDailyHealth()
  const goal = useStore(s => s.S.stepGoal)
  const openSheet = useUI(s => s.openSheet)
  if (!daily) return null
  const says = stepsText(daily[todayISO()]?.steps || 0, goal)
  return <button type="button" className="calm-link quiet" aria-label={`${says}. ${goal > 0 ? 'Change' : 'Set'} your goal`} onClick={() => openSheet(close => <GoalSheet usual={usualSteps(daily)} close={close} />)}>
    {says}{goal > 0 ? '' : ' ›'}</button>
}
