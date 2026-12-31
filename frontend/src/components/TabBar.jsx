import { useLocation, useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { t } from '../lib/i18n.js'
import { useConnectionTrouble } from './SyncBanner.jsx'
import { retapTab } from '../lib/scroll-top.js'

// Three words. Module scope, not TabBar's render body: declared inside it, `Tab` was a new function on
// every render, and React threw the button away each time, focus and all.
function Tab({ active, label, onClick, dot, dotLabel }) {
  return <button className={active ? 'on' : ''} aria-current={active ? 'page' : undefined} onClick={onClick} aria-label={dot ? label + ', ' + dotLabel : undefined}>
    <span className="tab-w">{label}{dot && <span className="tab-dot" aria-hidden="true" />}</span>
  </button>
}

// A screen without a tab of its own lights the tab it is opened from.
const PARENT = { food: 'home', week: 'me', plan: 'train', library: 'train', workout: 'train', stats: 'me', history: 'me', 'progress-photos': 'me', 'photo-timeline': 'me', measurements: 'me', settings: 'me', admin: 'me', trainer: 'me', coach: 'me' }

export default function TabBar() {
  const nav = useNavigate()
  const loc = useLocation()
  const user = useStore(s => s.user)
  const isGuest = useStore(s => s.isGuest())
  const running = useStore(s => !!s.S.active)
  // With the connection banner switched off, a sync problem shows as a dot on Me, where Settings is (#369, #330).
  const trouble = useConnectionTrouble()
  if (!user && !isGuest) return null
  const cur = loc.pathname.split('/')[1] || 'home'
  const on = k => cur === k || PARENT[cur] === k
  // Tabs are peers, not another level to unwind with Android Back. The one you are on takes you to
  // the top of its page instead (lib/scroll-top.js).
  const go = path => { if (loc.pathname !== path || loc.search) nav(path, { replace: true }); else retapTab(path) }
  return <nav id="tabbar">
    {/* The food diary lives on the server, so its tab shows only when signed in to one. */}
    {user && <Tab active={on('home')} label="Today" onClick={() => go('/home')} />}
    <Tab active={on('train')} label="Train" dot={running} dotLabel="workout running" onClick={() => go('/train')} />
    <Tab active={on('me')} label="Me" dot={trouble} dotLabel={t('Connection problem')} onClick={() => go('/me')} />
  </nav>
}
