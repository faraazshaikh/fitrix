// @vitest-environment happy-dom
import React, { act } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createRoot } from 'react-dom/client'
import { partnerCard } from '../../../api/partner.js'
import { weekSummary } from '../../../api/week-core.js'
vi.mock('../lib/api.js', () => ({ api: vi.fn(async () => ({ partner: null, shareWeight: false })) }))
import { PartnerSheet } from './PartnerSheet.jsx'

let host, root
beforeEach(() => { globalThis.IS_REACT_ACT_ENVIRONMENT = true; host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host) })
afterEach(() => { act(() => root.unmount()); host.remove() })

it('M2: says every number the partner is really sent, before linking', async () => {
  await act(async () => { root.render(<PartnerSheet close={() => {}} />) }); await act(async () => {})
  const words = { workouts: 'workouts', daysLogged: 'days', kcalAvg: 'average calories', proteinAvg: 'protein', waterAvg: 'water', habitsPct: 'habits as a %' }
  const sent = Object.keys(partnerCard('Ann', weekSummary({ S: {}, doc: {}, monday: '2026-12-21' }), false)).filter(k => !['name', 'monday', 'weight', 'weightShared'].includes(k))
  expect(sent.sort()).toEqual(Object.keys(words).sort())
  for (const w of Object.values(words)) expect(host.textContent).toContain(w)
})
