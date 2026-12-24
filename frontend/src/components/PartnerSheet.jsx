// Partner: link with one other person on the same server to see each other's week (api/partner.js).
// One makes a code, the other types it in. The list says exactly what api/partner.js partnerCard
// sends: a new number there needs its words here. English only.
import { useEffect, useState } from 'react'
import { useUI } from '../store/useUI.js'
import { api } from '../lib/api.js'
import { Button, Switch, TextField } from './ui.jsx'

const post = (url, body) => api(url, { method: 'POST', body: JSON.stringify(body) })

export function PartnerSheet({ close }) {
  const toast = useUI(s => s.toast)
  const [st, setSt] = useState(null)
  const [code, setCode] = useState(null)
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const load = () => api('/api/partner').then(setSt).catch(e => toast(e.message))
  useEffect(() => { load() }, [])
  const run = async (fn) => { setBusy(true); try { await fn() } catch (e) { toast(e.message || 'Could not do that') } finally { setBusy(false) } }

  if (!st) return <div className="muted">Loading…</div>
  const p = st.partner
  return <>
    <h3>Partner</h3>
    <div className="muted small" style={{ marginBottom: 12 }}>
      Link with one person, like your husband or wife. They see, for this week and last week: how many workouts you did, how many days
      you logged food, your average calories, protein and water, and your habits as a %. Your foods and recipes are shared too.
      Never shared: what you ate, your targets, photos, measurements, health data, and your talks with Coach.
    </div>
    {p ? <>
      <div className="card"><div style={{ fontWeight: 600 }}>Linked with {p.name}</div>
        <div className="muted small">You see each other's week on Progress, This week.</div></div>
      <div className="row between" style={{ padding: '10px 2px' }}>
        <span><span style={{ display: 'block' }}>Share my weight trend</span><span className="muted small">Your weekly average and change. Off unless you switch it on.</span></span>
        <Switch checked={!!st.shareWeight} disabled={busy} onChange={v => run(async () => { await post('/api/partner/share', { weight: v }); await load() })} aria-label="Share my weight trend" />
      </div>
      <Button disabled={busy} onClick={() => run(async () => { await post('/api/partner/leave', {}); toast('Unlinked'); await load() })}>Unlink</Button>
    </> : <>
      <div className="card">
        <div style={{ fontWeight: 600, marginBottom: 6 }}>Give your partner a code</div>
        {code ? <><div className="big" style={{ letterSpacing: 2 }} data-partner-code>{code}</div>
          <div className="muted small">Works once, for 24 hours. They type it in here on their phone.</div></>
          : <Button size="sm" disabled={busy} onClick={() => run(async () => { setCode((await post('/api/partner/code', {})).code) })}>Make a code</Button>}
      </div>
      <div className="card">
        <div style={{ fontWeight: 600, marginBottom: 6 }}>Or type theirs</div>
        <div style={{ display: 'flex', gap: 8 }}>
          <TextField value={typed} onChange={e => setTyped(e.target.value)} placeholder="ABCD2345" maxLength={12} autoCapitalize="characters" />
          <Button size="sm" variant="primary" disabled={busy || typed.trim().length < 8} onClick={() => run(async () => { await post('/api/partner/join', { code: typed }); toast('Linked'); await load() })}>Link</Button>
        </div>
      </div>
    </>}
    <div style={{ height: 10 }} />
    <Button variant="ghost" className="dim" onClick={close}>Close</Button>
  </>
}

export const partnerSheet = () => useUI.getState().openSheet(close => <PartnerSheet close={close} />)
