import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Placement } from './api'
import { OtherApps, OtherAppsSettings, otherAppsWords, sharingWords } from './OtherApps'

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

describe('sharingWords', () => {
  it('says what the next start takes when the switch was changed, and nothing when it is as running', () => {
    expect(sharingWords({ saved: true, now: false, by: 'settings' })).toBe('From the next start: on.')
    expect(sharingWords({ saved: false, now: true, by: 'settings' })).toBe('From the next start: off.')
    expect(sharingWords({ saved: true, now: true, by: 'settings' })).toBeNull()
  })

  it('says FORNAX_STUDIO_ENGINE wins, or that FORNAX_SERVER leaves the switch nothing to do', () => {
    expect(sharingWords({ saved: false, now: true, by: 'environment' })).toContain('FORNAX_STUDIO_ENGINE turns this on')
    expect(sharingWords({ saved: true, now: false, by: 'environment' })).toContain('FORNAX_STUDIO_ENGINE turns this off')
    expect(sharingWords({ saved: true, now: false, by: 'fornax-server' })).toContain('FORNAX_SERVER')
  })
})

describe('OtherAppsSettings', () => {
  it('has no switch in a browser, and tells of a server running in the backend', () => {
    expect(renderToStaticMarkup(createElement(OtherAppsSettings, { placement: placement() }))).toContain('Copy address')
    const off = renderToStaticMarkup(createElement(OtherAppsSettings, { placement: placement({ inProcess: undefined }) }))
    expect(off).not.toContain('Let other apps use these models')
    expect(off).not.toContain('Copy address')
  })
})
