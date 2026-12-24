import { expect, it } from 'vitest'
import { plainAddress } from './plain-address.js'

it('an address with a full stop at the end goes to the one without, path and all', () => {
  expect(plainAddress(new URL('https://fit.example.com./?a=1#/home'))).toBe('https://fit.example.com/?a=1#/home')
  expect(plainAddress(new URL('http://gym.lan.:8080/x/'))).toBe('http://gym.lan:8080/x/')
})
it('every other address is left alone, the phone app included', () => {
  for (const u of ['https://fit.example.com/#/home', 'http://localhost:8080/', 'http://192.168.1.5/', 'capacitor://localhost/']) expect(plainAddress(new URL(u))).toBeNull()
  expect(plainAddress(undefined)).toBeNull()
})
