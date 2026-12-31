import { describe, expect, it } from 'vitest'
import { plainError } from './plain-error.js'

const err = (message, extra = {}) => Object.assign(new Error(message), extra)

describe('plainError', () => {
  it('never shows what a browser says when nothing answered', () => {
    for (const m of ['Failed to fetch', 'Load failed', 'NetworkError when attempting to fetch resource.']) expect(plainError(new TypeError(m))).toMatch(/^No connection to your server/)
    expect(plainError(err('network', { code: 'network' }))).toMatch(/^No connection/)
  })
  it('a proxy that answers while the server updates is not a refusal', () => {
    expect(plainError(err('HTTP 502', { status: 502, data: {}, foreign: true }))).toMatch(/not ready right now/)
    expect(plainError(err('odd', { code: 'bad-response', status: 200 }))).toMatch(/not ready right now/)
  })
  it('keeps what Fitrix itself said', () => {
    expect(plainError(err('Coach took too long.', { status: 502, data: { code: 'provider' } }))).toBe('Coach took too long.')
    expect(plainError(err('The server did not answer in time.', { code: 'timeout' }))).toBe('The server did not answer in time.')
    expect(plainError(err('This phone is not connected to a server.', { code: 'not-paired', status: 0 }))).toBe('This phone is not connected to a server.')
    expect(plainError(err(''), 'Could not save that')).toMatch(/^No connection/); expect(plainError(err('', { status: 400, data: {} }), 'Could not save that')).toBe('Could not save that')
  })
})
