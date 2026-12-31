// What to say when a request (api.js) fails, in words a person can use. What the API itself said is shown as
// it is. A fetch that got no answer says "Failed to fetch", and a proxy in front has a page of its own while
// the server updates itself: those two get a sentence here. English only, like the screens that use it.
export function plainError(e, fallback = 'Something went wrong. Try again.') {
  if (e?.foreign || e?.code === 'bad-response') return 'Your server is not ready right now. Try again in a minute.'
  if (e && e.status == null && !e.data && (!e.code || e.code === 'network')) return 'No connection to your server. Check your internet, then try again.'
  return e?.message || fallback
}
