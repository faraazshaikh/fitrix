// @vitest-environment happy-dom
import React, { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'

const calls = vi.hoisted(() => [])
vi.mock('../lib/api.js', () => ({
  api: vi.fn(async (path, opts) => {
    calls.push([path, opts && opts.body ? JSON.parse(opts.body) : null])
    if (path === '/api/intake' && !opts) return { intake: null, trainer: { name: 'Tara' }, aiAvailable: true }
    if (path === '/api/intake') return { ok: true, v: 1 }
    throw new Error('unexpected ' + path)
  }),
}))
import TraineeIntake from './TraineeIntake.jsx'

let host, root
beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  calls.length = 0
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host)
  useUI.setState({ toast: vi.fn() })
})
afterEach(() => { act(() => root.unmount()); host.remove() })

const mount = async user => {
  useStore.setState({ user })
  await act(async () => { root.render(<MemoryRouter><TraineeIntake /></MemoryRouter>) })
  await act(async () => {})
}
const button = label => [...host.querySelectorAll('button')].find(b => b.textContent.trim() === label)
const click = async el => { await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })) }) }

describe('the trainee intake screen', () => {
  it('asks to sign in, and asks the server nothing, without a profile', async () => {
    await mount(null)
    expect(host.textContent).toContain('Sign in to your Fitrix server')
    expect(calls).toEqual([])
  })

  it('will not leave the first page without a date of birth, and says why', async () => {
    await mount({ id: 'u1', myTrainer: { name: 'Tara' } })
    expect(host.querySelector('h1').textContent).toBe('About you')
    await click(button('Next'))
    expect(host.querySelector('[role="alert"]').textContent).toContain('date of birth')
    expect(host.querySelector('h1').textContent).toBe('About you')
    expect(calls.filter(c => c[1])).toEqual([])
  })
})
