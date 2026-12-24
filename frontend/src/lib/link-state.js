// Whether this phone's pairing is still to be read (lib/mobile.js loadRemoteFile): from the moment the
// app opens until the store has it, and for as long as it is there but cannot be read. Meanwhile
// requests fail like ones without a network, so whatever is logged is kept, and nothing says "not
// paired". On its own so that lib/api.js and the store can share it.
let unread = false
export const setLinkUnread = on => { unread = !!on }
export const isLinkUnread = () => unread
