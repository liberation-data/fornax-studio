import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Placement } from './api'
import type { ServerChoiceState } from './ServerChoice'
import { serverWords, SharedServerArea, SharedServerView, showsArea, STOP_ASK } from './SharedServer'

const state = (s: Partial<ServerChoiceState> = {}): ServerChoiceState =>
  ({ choice: 'shared', engine: 'shared', by: 'settings', stopped: false, busy: false, message: '', seq: 1, ...s })
const placement = (p: Partial<Placement> = {}): Placement => ({
  placement: 'server', server: 'http://127.0.0.1:54154', provided: true, valid: true, problem: null, local: 'off', features: {}, shared: true, ...p,
})

describe('the words', () => {
  it('asks first, naming what other apps lose, with Stop server repeating the verb', () => {
    expect(STOP_ASK).toEqual({ title: 'Stop the shared server?', message: 'Other apps using it lose their models too.', confirmLabel: 'Stop server', cancelLabel: 'Cancel' })
  })

  it('says the server is stopped, with no address; else where it is, or why it couldn\'t be joined', () => {
    expect(serverWords(state({ stopped: true }), placement())).toBe('The shared server is stopped. Studio won’t start it again until you start it here.')
    expect(serverWords(state(), placement())).toContain('at http://127.0.0.1:54154')
    expect(serverWords(state(), placement({ notJoined: 'no fornax launcher' }))).toBe('Studio couldn’t join the shared server: no fornax launcher')
    expect(serverWords(state(), undefined)).toBe('Studio uses the shared Fornax4j server. Other apps on this computer use it too.')
  })

  it('shows only on the shared server Settings chose', () => {
    expect([showsArea(state()), showsArea(state({ stopped: true }))]).toEqual([true, true])
    expect(showsArea(state({ choice: 'private', engine: 'studio' }))).toBe(false)
    expect(showsArea(state({ by: 'environment' }))).toBe(false)
    expect(showsArea(null)).toBe(false)
  })
})

describe('SharedServerView', () => {
  const view = (over: Partial<Parameters<typeof SharedServerView>[0]> = {}) => renderToStaticMarkup(createElement(SharedServerView, {
    state: state(), placement: placement(), asking: false, onAsk: () => {}, onCancel: () => {}, onStop: () => {}, onStart: () => {}, ...over,
  }))

  it('running, offers Stop server, and says what the last change said', () => {
    const html = view({ state: state({ message: 'Studio joined the shared server again.' }) })
    expect(html).toContain('Stop server')
    expect(html).not.toContain('Start server')
    expect(html).toContain('Studio joined the shared server again.')
  })

  it('stopped, offers Start server, and says why it couldn\'t stop when it couldn\'t', () => {
    const stopped = view({ state: state({ stopped: true, message: 'Stopped the shared server (pid 4242).' }) })
    expect(stopped).toContain('Start server')
    expect(stopped).toContain('Stopped the shared server (pid 4242).')
    const couldnt = view({ state: state({ message: 'Couldn’t stop the shared server: This Studio’s backend can’t stop the shared server yet.' }) })
    expect(couldnt).toContain('Stop server')
    expect(couldnt).toContain('can’t stop the shared server yet.')
  })

  it('disables its button while a change is under way, from either window', () => {
    expect(view({ state: state({ busy: true, message: 'Switching to Studio’s own server…' }) })).toMatch(/<button[^>]*disabled/)
    expect(view()).not.toMatch(/<button[^>]*disabled/)
  })
})

describe('SharedServerArea', () => {
  it('shows nothing in a browser, where there is no desktop app to ask', () => {
    expect(renderToStaticMarkup(createElement(SharedServerArea))).toBe('')
  })
})
