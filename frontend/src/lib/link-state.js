// Whether this phone's pairing is there but could not be read yet (lib/mobile.js loadRemoteFile).
// Until it can be, requests fail like ones without a network, so whatever is logged meanwhile is
// kept, and nothing says "not paired". On its own so that lib/api.js and the store can share it.
let unread = false
export const setLinkUnread = on => { unread = !!on }
export const isLinkUnread = () => unread
