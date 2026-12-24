// Speech to text for "Talk to Coach": one utterance, then the words. In a browser, the Web
// Speech API where it exists (Chrome). In the Android app, the phone's own recogniser through the
// SpeechListen plugin (android/.../SpeechListenPlugin.java); an app built before it has no mic
// button, rather than one that fails. Nothing is recorded or sent anywhere by this file: the
// words go to Coach as a typed message would.
import { MOBILE, nativePlatform } from './mobile.js'
import { speechLang } from './speech.js'

let nativeP = null
const native = () => nativeP || (nativeP = (async () => {
  if (!MOBILE || (await nativePlatform()) !== 'android') return null
  const { Capacitor, registerPlugin } = await import('@capacitor/core')
  return Capacitor.isPluginAvailable('SpeechListen') ? { L: registerPlugin('SpeechListen') } : null
})().catch(() => null))

const webSR = () => (typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition)) || null

let nativeOk = null
/** Whether a mic button makes sense here. Settles the native check in the background. */
export function listenSupported() {
  if (!MOBILE) return !!webSR()
  if (nativeOk == null) native().then(n => { nativeOk = !!n })
  return !!nativeOk
}

/** The same, once it is known for sure: the first screen drawn asks before the phone has answered. */
export async function listenReady() {
  if (!MOBILE) return !!webSR()
  nativeOk = !!(await native())
  return nativeOk
}

/** Listens once; resolves with what was said ('' for silence), or rejects with a plain message. */
export async function listen({ lang = speechLang(), timeoutMs = 20000 } = {}) {
  const n = await native()
  if (n) {
    const perm = await n.L.requestPermissions().catch(() => null)
    if (perm && perm.microphone && perm.microphone !== 'granted') throw new Error('Fitrix needs the microphone to hear you. You can type instead.')
    const r = await n.L.listen({ lang })
    return String(r && r.text || '').trim()
  }
  const SR = webSR()
  if (!SR) throw new Error('Speaking is not available here. You can type instead.')
  return new Promise((resolve, reject) => {
    const rec = new SR()
    rec.lang = lang; rec.interimResults = false; rec.maxAlternatives = 1
    let said = ''
    const stop = setTimeout(() => { try { rec.stop() } catch { /* already stopped */ } }, timeoutMs)
    rec.onresult = e => { said = Array.from(e.results).map(r => r[0]?.transcript || '').join(' ') }
    rec.onerror = e => { clearTimeout(stop); reject(new Error(e.error === 'not-allowed' ? 'Fitrix needs the microphone to hear you. You can type instead.' : e.error === 'no-speech' ? 'I did not hear anything. Try again, or type.' : 'Could not hear that. You can type instead.')) }
    rec.onend = () => { clearTimeout(stop); resolve(said.trim()) }
    rec.start()
  })
}

export function _resetListen() { nativeP = null; nativeOk = null }
