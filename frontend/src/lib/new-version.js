// The phone app and the web app load their screens from the server, and a new version is fetched in
// the background by the service worker (public/sw.js). The page already open goes on running the old
// one until it is loaded again, and a phone keeps an app alive for days: after an update the screens
// stayed old, and pulling down said "Up to date". So once the new worker has taken over, the page
// loads itself again, but only at a moment when nobody can lose anything by it.
const LOOK_MS = 10 * 60 * 1000       // coming back to the app asks for a new version at most this often
const AGAIN_MS = 10 * 60 * 1000      // and it never loads itself twice within this
const KEY = 'fitrix_reloaded_at'

let ready = false, attempt = () => false
/** Whether a newer version is on the device and only a reload away. */
export const newVersionReady = () => ready

/** A pull-down refresh: waits a moment for a version that is just coming in, then loads it if it is safe. */
export async function takeNewVersion({ sw = navigator.serviceWorker, waitMs = 12000 } = {}) {
  const reg = await sw?.getRegistration?.()
  if (!reg) return false
  await reg.update?.()
  if (!ready && (reg.installing || reg.waiting)) await new Promise(done => { sw.addEventListener('controllerchange', done, { once: true }); setTimeout(done, waitMs) })
  return attempt()
}

/**
 * Whether loading the page again now would cost anything: a workout on screen, an open sheet, a
 * conversation with Coach, or words typed into a field.
 */
export function safeToReload({ state, sheets = 0, path = '', doc = document } = {}) {
  if (state?.active || sheets > 0) return false
  if (/^\/(workout|checkin|coach|plan\/r|plan\/prog)(\/|$)/.test(path)) return false
  return ![...doc.querySelectorAll('input,textarea')].some(f => (f === doc.activeElement || f.tagName === 'TEXTAREA') && !/^(checkbox|radio|range|button|submit|hidden)$/.test(f.type) && f.value)
}

/**
 * Starts watching. `canReload()` says whether now is a good moment. Returns { tryNow }, which loads
 * the new version if there is one and it is safe, and says whether it did.
 */
export function watchNewVersion({ sw = navigator.serviceWorker, doc = document, win = window, canReload, reload = () => win.location.reload(), now = Date.now, store = win.sessionStorage }) {
  ready = false
  if (!sw) return { tryNow: () => false }
  // With no worker in charge yet this is the first visit, and the page is already the newest.
  let had = !!sw.controller, touched = false, looked = now()
  const tryNow = () => {
    if (!ready || !canReload()) return false
    try { if (now() - Number(store.getItem(KEY) || 0) < AGAIN_MS) return false; store.setItem(KEY, String(now())) } catch { return false }
    ready = false
    reload()
    return true
  }
  attempt = tryNow
  sw.addEventListener('controllerchange', () => {
    if (!had) { had = true; return }
    ready = true
    // In the background, or just opened and not touched yet: nobody is in the middle of something.
    if (doc.visibilityState === 'hidden' || !touched) tryNow()
  })
  doc.addEventListener('pointerdown', () => { touched = true }, { passive: true, capture: true })
  doc.addEventListener('visibilitychange', () => {
    touched = false
    if (tryNow() || doc.visibilityState !== 'visible' || now() - looked < LOOK_MS) return
    looked = now()
    Promise.resolve(sw.getRegistration?.()).then(r => r?.update?.()).catch(() => {})
  })
  return { tryNow }
}
