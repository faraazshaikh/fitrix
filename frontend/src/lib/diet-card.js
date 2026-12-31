// The words on a proposed change to My diet (views/CoachTalk.jsx). The steps and the numbers are the
// server's (api/coach-talk.js). English only.
import { amountText } from './food-diary.js'

const MEAL = { breakfast: 'breakfast', lunch: 'lunch', snacks: 'snacks', dinner: 'dinner' }
export function stepText(r) {
  const from = r.from && amountText(r.from), to = r.to && amountText(r.to), meal = MEAL[r.slot]
  if (r.op === 'remove') return { title: r.from.name, line: `Taken out of ${meal}` }
  if (r.op === 'add') return { title: r.to.name, line: `${to}, new at ${meal}` }
  if (r.op === 'move') return { title: r.to.name, line: `From ${MEAL[r.fromSlot]} to ${meal}` }
  if (r.op === 'swap') return { title: r.to.name, line: `${to} at ${meal}, instead of ${r.from.name} (${from})` }
  return { title: r.to.name, line: `${to} at ${meal}, was ${from}` }
}
