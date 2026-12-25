// What the diet screen says (views/Diet.jsx). Every number comes from the server (api/diet.js); this only
// puts it in words. English only.
import { amountText, kcalText, SLOTS } from './food-diary.js'

const GOAL = { lose: 'lose fat', gain: 'build muscle', recomp: 'your body recomp', strength: 'getting stronger', general: 'general fitness', endurance: 'your endurance' }
const goalOf = g => (g?.id === 'fat' ? `reach ${g.fat}% body fat` : GOAL[g?.id])
/** "To lose fat", "For your body recomp", "For your target" when no goal was given. */
export const forGoal = g => { const w = goalOf(g); return !w ? 'For your target' : (/^(lose|build|reach)/.test(w) ? 'To ' : 'For ') + w }
export const slotName = id => SLOTS.find(s => s.id === id)?.label.toLowerCase() || ''

/** "lose about 0.4 kg a week", "stay about the same weight"; '' when the burn is not known. */
export function paceText(kg) {
  if (kg == null) return ''
  return Math.abs(kg) < 0.08 ? 'stay about the same weight' : `${kg < 0 ? 'lose' : 'gain'} about ${Math.max(0.1, Math.round(Math.abs(kg) * 10) / 10)} kg a week`
}
const list = l => (l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' or ' + l.at(-1))
const signed = n => (n > 0 ? '+' : n < 0 ? '−' : '') + kcalText(Math.abs(n))

/** One change as a line: { id, text: 'Rice, 150 to 80 g', kcal: '−91' }. Two of the same food say which meal. */
const line = (c, all) => {
  const twice = all.filter(x => x.name === c.name).length > 1
  return { id: c.id, text: `${c.name}${twice ? ' at ' + slotName(c.slot) : ''}, ${c.from} to ${amountText({ qty: c.to, unit: c.unit, unitName: c.unitName })}`, kcal: signed(c.kcal) }
}

/** The verdict: { title, cut: [line], add: [line], lines: [sentence], action: 'apply' | 'setup' | null }. */
export function verdict(a, goal) {
  const out = { title: '', cut: [], add: [], lines: [], action: null }
  if (!a || a.state === 'empty') return out
  if (a.state === 'silent') return { ...out, title: 'No advice here', lines: ['Fitrix does not say what to cut or add for you. Please ask your doctor or a dietitian.'] }
  if (a.state === 'no-target') return { ...out, title: 'What is your goal?', lines: ['Answer a few questions, and Fitrix tells you what to cut and what to add.'], action: 'setup' }
  const ch = a.changes || []
  out.cut = ch.filter(c => c.kcal < 0).map(c => line(c, ch)); out.add = ch.filter(c => c.kcal >= 0).map(c => line(c, ch))
  if (a.tooLittle) out.lines.push('This is very little food for a day. If something is missing, add it first.')
  if (a.state === 'fits') out.lines.push(a.pace == null ? 'Nothing to change.' : `Nothing to change. You would ${paceText(a.pace)}.`)
  if (ch.length) {
    const p = paceText(a.paceAfter)
    out.lines.push(`Then you eat ${kcalText(a.after.kcal)} a day${a.p ? `, with ${Math.round(a.after.p)} g protein` : ''}${p ? `, and ${p}` : ''}.`)
    out.action = 'apply'
  }
  const such = a.ideas?.length ? `, such as ${list(a.ideas)}` : ''
  if (a.state === 'no-cut') out.lines.push('This is over your target, but Fitrix suggests no cuts for you now.')
  else if (a.over) out.lines.push(`${ch.length ? 'That is still' : 'This is'} about ${kcalText(a.over)} over. ${a.leaveOut ? `Leaving out ${a.leaveOut.name} takes off ${kcalText(a.leaveOut.kcal)} more.` : 'Leave one food out, or pick a lighter one.'}`)
  if (a.proteinShort) {
    out.lines.push(a.under >= 100 ? `${ch.length ? 'That leaves' : 'There is'} room for about ${kcalText(a.under)} more, and you are about ${a.proteinShort} g short of protein. Add a protein food${such}.`
      : `You are ${ch.length ? 'still ' : ''}about ${a.proteinShort} g short of protein. Swap something for a protein food${such}.`)
  } else if (a.under) out.lines.push(`${ch.length ? 'That is still' : 'This is'} about ${kcalText(a.under)} under. Add a food you like.`)
  if (a.unknownProtein) out.lines.push(`${a.unknownProtein === 1 ? 'One food has' : a.unknownProtein + ' foods have'} no protein number, so your real protein may be higher.`)
  out.title = a.state === 'fits' ? 'This fits your goal' : forGoal(goal)
  return out
}
