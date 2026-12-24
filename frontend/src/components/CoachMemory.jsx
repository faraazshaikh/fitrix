// "What Coach remembers" (Settings → Data & backup): the weekly check-ins kept on the server, whether
// the next one is told about the last, and the way back from "no calorie cuts", which Coach sets for
// four weeks after someone shares food worries and which only the person can lift, with a clear yes.
// Shows nothing while there is nothing kept.
import { useEffect, useState } from 'react'
import { useUI } from '../store/useUI.js'
import { api } from '../lib/api.js'
import { fmtDate, todayISO } from '../lib/format.js'
import { confirmSheet } from '../sheets.jsx'
import { Section, Row, Button, Switch } from './ui.jsx'

const post = (path, body) => api('/api/coach/checkin/' + path, { method: 'POST', body: JSON.stringify(body) })
const aboutOf = c => (c.status === 'open' ? 'Not finished' : c.verdict?.focus || (c.quick ? 'Quick check-in' : 'Check-in'))

export default function CoachMemory() {
  const toast = useUI(s => s.toast)
  const [kept, setKept] = useState(null)   // { items, memoryOff, noCutUntil }
  useEffect(() => {
    let on = true
    api('/api/coach/checkins').then(r => { if (on && Array.isArray(r?.items)) setKept(r) }).catch(() => { /* offline: nothing to show */ })
    return () => { on = false }
  }, [])
  if (!kept) return null
  const { items, memoryOff } = kept
  const noCuts = kept.noCutUntil && kept.noCutUntil >= todayISO() ? kept.noCutUntil : null
  if (!items.length && !memoryOff && !noCuts && !kept.aiConsent) return null

  const run = async (path, body, change) => {
    try { const r = await post(path, body); setKept(k => change(k, r)) } catch (e) { toast(e.message || 'Could not reach your server') }
  }
  const settings = body => run('settings', body, (k, r) => ({ ...k, memoryOff: r.memoryOff, noCutUntil: r.noCutUntil }))
  const allowCuts = () => confirmSheet({
    title: 'Allow calorie cuts again?',
    message: 'Coach stopped suggesting cuts after what you shared about eating. If food is still weighing on you, leave this on and talk to a GP first.',
    confirmText: 'Allow cuts again', cancelText: 'Keep it on', onConfirm: () => settings({ noCut: false }),
  })
  const remove = c => confirmSheet({
    title: 'Delete this check-in?', message: 'The conversation is removed from your server. Your targets stay as they are.',
    confirmText: 'Delete', danger: true, onConfirm: () => run('delete', { id: c.id }, k => ({ ...k, items: k.items.filter(x => x.id !== c.id) })),
  })
  const removeAll = () => confirmSheet({
    title: 'Delete all check-ins?', message: 'Every conversation with Coach is removed from your server. Your targets stay as they are.',
    confirmText: 'Delete all', danger: true, onConfirm: () => run('delete', { all: true }, k => ({ ...k, items: [] })),
  })

  return <Section title="What Coach remembers" footer="Your weekly check-ins, kept on your Fitrix server. Deleting them does not change your plan.">
    <Row icon="sparkles" iconTint="var(--indigo)" title="Remember my last check-in" subtitle="So the next one can follow up on it.">
      <Switch aria-label="Remember my last check-in" checked={!memoryOff} onChange={v => settings({ memoryOff: !v })} />
    </Row>
    {kept.aiConsent && <Row icon="shield" iconTint="var(--acc)" title={'Check-ins may use ' + kept.aiConsent.name} subtitle={'Allowed ' + fmtDate(kept.aiConsent.on, false, true) + '. Coach asks again after you withdraw it.'}>
      <Button size="sm" onClick={() => run('consent', { allow: false }, k => ({ ...k, aiConsent: null }))}>Withdraw</Button>
    </Row>}
    {noCuts && <Row icon="shield" iconTint="var(--green)" title={'No calorie cuts until ' + fmtDate(noCuts, false, true)} subtitle="Set after what you shared about eating.">
      <Button size="sm" onClick={allowCuts}>Allow again</Button>
    </Row>}
    {items.map(c => <Row key={c.id} icon="note" iconTint="var(--blue)" title={fmtDate(c.startedOn, false, true)} subtitle={aboutOf(c)}>
      <Button size="sm" aria-label={'Delete the check-in of ' + fmtDate(c.startedOn, false, true)} onClick={() => remove(c)}>Delete</Button>
    </Row>)}
    {items.length > 0 && <Row icon="trash" iconTint="var(--red)" title="Delete all check-ins" danger onClick={removeAll} />}
  </Section>
}
