// A photo of a meal, as "What did you eat?" sends it: drawn again at 1,024 px as a JPEG, so it is small
// and carries nothing of the original file, such as where it was taken. It is never stored.
import { decodeImage } from './media-ingest.js'

const EDGE = 1024, MAX_FILE = 40 * 1024 * 1024
const BAD = 'That photo could not be read. Try another one.'

/** A picked file as a JPEG data URL. Throws with a plain message. */
export async function mealPhoto(file, { doc = document } = {}) {
  if (!file || !/^image\//.test(file.type || 'image/') || file.size > MAX_FILE) throw new Error(BAD)
  let pic
  try { pic = await decodeImage(file, file.type || 'image/jpeg', { doc }) } catch { throw new Error(BAD) }
  const canvas = doc.createElement('canvas')
  try {
    const scale = Math.min(1, EDGE / Math.max(pic.width, pic.height))
    canvas.width = Math.max(1, Math.round(pic.width * scale)); canvas.height = Math.max(1, Math.round(pic.height * scale))
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.imageSmoothingQuality = 'high'; ctx.drawImage(pic.source, 0, 0, canvas.width, canvas.height)
    const url = canvas.toDataURL('image/jpeg', 0.8)
    if (!url.startsWith('data:image/jpeg')) throw new Error(BAD)
    return url
  } finally { pic.close(); canvas.width = 0; canvas.height = 0 }   // a phone keeps canvas memory until it is emptied
}
