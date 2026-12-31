// What the workout Coach says, written into its kept thread (S.coach.chat): how a job ended, and the answer to
// a question. Shared by its own screen (views/CoachChat.jsx) and the one chat (views/CoachTalk.jsx).
// `heard(line)`: called for each new line of the Coach's in that thread, also those the cards write.
import { useEffect, useRef } from 'react'
import { useStore } from '../store/useStore.js'
import { t } from './i18n.js'
import { appendChat, recordTiming } from './coach.js'
import { awaitedJob, jobErrorText, resolvePending, settleAwaited } from './coach-api.js'

const NONE = { job: null, pending: null, loading: true, last: null, refresh: () => {} }
export function useCoachThread(status, heard = null) {
  const { job, pending, loading, lastError, last, refresh } = status || NONE
  const update = useStore(s => s.update)
  const chat = useStore(s => s.S.coach?.chat)
  const prevJob = useRef(null)
  const seen = useRef(null)

  // A job that ends is either a proposal, "nothing to change", or a failure. The server tells
  // the client none of that directly — the job simply stops appearing — so the transition is
  // read here, once, and written into the thread as the Coach's reply. Two ways to see it end:
  // the job was seen running and is now gone, or the run this app started (its id came back
  // from the start request) is already the server's last outcome — a provider that refuses the
  // connection fails the run before the first status poll, and it is never seen running at all.
  useEffect(() => {
    if (loading) return
    const was = prevJob.current
    prevJob.current = job
    if (job) return
    const mine = awaitedJob()
    const endedUnseen = !was && !!mine && last?.id === mine
    if (!was && !endedUnseen) return
    settleAwaited(was ? was.id : mine)
    const ms = was?.startedAt ? Date.now() - was.startedAt : 0
    update(s => {
      // A run that ended unseen has no duration worth learning from.
      if (was) recordTiming(s, ms)
      // A proposal already applied or discarded was settled on another device (#779): its reply is
      // in that device's thread, which syncs here. "Nothing I would change" would be wrong.
      const settled = last?.outcome === 'applied' || last?.outcome === 'dismissed' || last?.outcome === 'ready'
      if (!pending && !settled) {
        const cls = lastError?.errorClass || (last?.outcome === 'failed' ? (last.errorClass || 'internal') : null)
        appendChat(s, cls
          ? { role: 'coach', kind: 'error', text: jobErrorText(cls, lastError?.detail) }
          : { role: 'coach', kind: 'nochange', text: last?.reading
            ? last.reading
            : t('I looked through everything and there is nothing I would change right now. Keep it up, and ask me again after a few more sessions.') })
      }
    })
  }, [job, pending, loading, last?.id])

  // An answer to a question (an `ask` job) has nothing to decide: it goes into the thread as the
  // Coach's reply, once — `pid` names the job it answers, so a second render or a poll that still
  // shows it pending cannot write it twice — and the server is told it was read.
  useEffect(() => {
    if (!pending || pending.kind !== 'ask' || job) return
    update(s => {
      if ((s.coach?.chat || []).some(m => m.pid === pending.id)) return
      appendChat(s, { role: 'coach', kind: 'text', text: String(pending.answer || ''), pid: pending.id })
    })
    resolvePending({ accepted: ['ask'] }).catch(() => {}).finally(() => refresh())
  }, [pending?.id, !!job])

  useEffect(() => {
    if (!heard) return
    const first = !seen.current
    seen.current ||= new Set()
    for (const m of chat || []) {
      if (seen.current.has(m.id)) continue
      seen.current.add(m.id)
      if (!first && m.role === 'coach' && m.text) heard(m)
    }
  }, [chat, heard])
}
