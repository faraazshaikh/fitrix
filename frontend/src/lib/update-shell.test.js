// The served shell (lib/mobile.js SHELL): the screens are always the server's newest, so only an
// out-of-date native shell is offered a new .apk.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const native = vi.hoisted(() => ({ version: '1.8.0' }))
vi.mock('./mobile.js', () => ({ MOBILE: true, SHELL: true }))
vi.mock('@capacitor/app', () => ({ App: { getInfo: async () => ({ version: native.version }) } }))

import { checkForUpdate, resetUpdateCheck, SHELL_MIN } from './update.js'

const release = { tag_name: 'v9.9.9', assets: [{ name: 'openGym-9.9.9.apk', browser_download_url: 'https://x/openGym-9.9.9.apk' }, { name: 'openGym-9.9.9.apk.sha256', browser_download_url: 'https://x/h' }] }

describe('update check in the served shell', () => {
  beforeEach(() => {
    resetUpdateCheck()
    globalThis.fetch = vi.fn(async () => ({ ok: true, status: 200, json: async () => release }))
  })
  afterEach(() => { vi.restoreAllMocks() })

  it('offers nothing when the native shell is new enough, and does not ask GitHub', async () => {
    native.version = SHELL_MIN
    const r = await checkForUpdate()
    expect(r.hasUpdate).toBe(false)
    expect(globalThis.fetch).not.toHaveBeenCalled()
  })

  it('offers the new .apk once when the native shell is older than SHELL_MIN', async () => {
    native.version = '1.7.0'
    const r = await checkForUpdate()
    expect(r.hasUpdate).toBe(true)
    expect(r.apkUrl).toBe('https://x/openGym-9.9.9.apk')
  })
})
