// Every place the app sends someone is a screen that exists (Dec 2026: many went, and a link left
// behind would land on Today without a word).
import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PAGES, HUBS } from './views/settings-pages.js'

const src = join(__dirname), read = f => readFileSync(join(src, f), 'utf8')
const files = readdirSync(src, { recursive: true }).map(String).filter(f => /\.jsx?$/.test(f) && !/\.test\.|locales|instr|exercise-/.test(f))
const routes = [...read('App.jsx').matchAll(/<Route path="(\/[^"]*)"/g)].map(m => new RegExp('^' + m[1].replace(/:\w+/g, '[^/]+') + '$'))
const links = files.flatMap(f => [...read(f).matchAll(/(?:\bnav|switchTab|\bgo|navigate|closeThenNav\(close,)\(?\s*'(\/[^'?]*)|data-back="(\/[^"]*)"|\bto: '(\/[^'?]*)'/g)].map(m => [f, (m[1] || m[2] || m[3])]))

describe('links', () => {
  it('finds the routes and the links', () => { expect(routes.length).toBeGreaterThan(15); expect(links.length).toBeGreaterThan(30) })
  it('each one reaches a real screen', () => {
    // A link built from a value ends in a slash here: any id will do.
    const lost = links.filter(([f, to]) => f !== 'lib/tour.js' && to !== '/' && !routes.some(r => r.test(to.endsWith('/') ? to + 'x' : to)))
    expect(lost).toEqual([])
  })
  it('the screens that were cut are not linked from anywhere', () => {
    expect(links.filter(([, to]) => /muscles|structural|checkin$|programmes|prog\//.test(to) && to !== '/coach/checkin')).toEqual([])
    for (const id of ['modules']) expect(PAGES[id]).toBeUndefined()
    for (const h of Object.values(HUBS)) for (const p of h.pages) expect(PAGES[p], p).toBeTruthy()
  })
})
