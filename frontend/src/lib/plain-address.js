// "fit.example.com." with a full stop at the end is the same server to DNS and another site to the
// browser: passkeys, the sign-in and everything kept on the device belong to the address without it,
// and the server refuses what comes from the other one. Opened that way, move to the real address.
/** The address to go to instead, or null when this one is fine. */
export function plainAddress(loc) {
  if (!/^https?:$/.test(loc?.protocol || '') || !/[^.]\.+$/.test(loc.hostname || '')) return null
  return loc.protocol + '//' + loc.hostname.replace(/\.+$/, '') + (loc.port ? ':' + loc.port : '') + loc.pathname + loc.search + loc.hash
}
