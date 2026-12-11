import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Placement } from './api'
import { OtherApps, otherAppsWords } from './OtherApps'

const placement = (p: Partial<Placement> = {}): Placement => ({
  placement: 'server', server: 'http://127.0.0.1:54154', provided: false, valid: true, problem: null, local: 'on', features: {}, inProcess: true, ...p,
})

describe('otherAppsWords', () => {
  it('gives the address the backend bound, and nothing about the port when it got the one it wanted', () => {
    const words = otherAppsWords(placement(), { usable: true, says: 'kept' })
    expect(words.address).toContain('http://127.0.0.1:54154')
    expect(words.port).toBeNull()
    expect(words.key).toBe('They need the key Studio keeps for them, sent as a bearer token.')
  })

  it('says the port was taken, and to use the address shown, after a fallback', () => {
    const words = otherAppsWords(placement({ server: 'http://127.0.0.1:41234', portTaken: 54154 }), { usable: true, says: 'kept' })
    expect(words.address).toContain('http://127.0.0.1:41234')
    expect(words.port).toContain('Another program had port 54154')
    expect(words.port).toContain('use the address shown')
  })

  it('gives the launcher\'s reason when the server takes no key of Studio\'s', () => {
    const says = 'No key for other apps: this system has no keychain to keep one in, so the server takes only Studio\'s own requests.'
    expect(otherAppsWords(placement(), { usable: false, says }).key).toBe(says)
  })

  it('says nothing of the key until the desktop app answers, and where one comes from when the app made none', () => {
    expect(otherAppsWords(placement(), undefined).key).toBeNull()
    expect(otherAppsWords(placement(), null).key).toContain('fornax server keys add')
  })
})

describe('OtherApps', () => {
  it('offers the address to copy, and in a browser no key', () => {
    const html = renderToStaticMarkup(createElement(OtherApps, { placement: placement({ portTaken: 54154, server: 'http://127.0.0.1:41234' }) }))
    expect(html).toContain('http://127.0.0.1:41234')
    expect(html).toContain('Another program had port 54154')
    expect(html).toContain('Copy address')
    expect(html).not.toContain('Copy key')
    expect(html).toContain('role="status"')
  })
})
