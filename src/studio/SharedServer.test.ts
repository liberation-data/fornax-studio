import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Placement } from './api'
import type { ServerChoiceState } from './ServerChoice'
import { readNow } from './usePlacement'
import { serverWords, SharedServerArea, SharedServerView, showsArea, STOP_ASK } from './SharedServer'

const state = (s: Partial<ServerChoiceState> = {}): ServerChoiceState =>
  ({ choice: 'shared', engine: 'shared', by: 'settings', busy: false, message: '', seq: 1, ...s })
const placement = (p: Partial<Placement> = {}): Placement => ({
  placement: 'server', server: 'http://127.0.0.1:54154', provided: true, valid: true, problem: null, local: 'off', features: {}, shared: true, ...p,
})

describe('the words', () => {
  it('asks first, naming what other apps lose, with Stop server repeating the verb', () => {
    expect(STOP_ASK).toEqual({ title: 'Stop the shared server?', message: 'Other apps using it lose their models too.', confirmLabel: 'Stop server', cancelLabel: 'Cancel' })
  })

  it('says the server is stopped, with no address; else where it is, or why it couldn\'t be joined', () => {
    expect(serverWords(placement({ stopped: true }))).toBe('The shared server is stopped. Studio won’t start it again until you start it here.')
    expect(serverWords(placement())).toContain('at http://127.0.0.1:54154')
    expect(serverWords(placement({ stopped: false }))).toContain('at http://127.0.0.1:54154')
    expect(serverWords(placement({ notJoined: 'no fornax launcher' }))).toBe('Studio couldn’t join the shared server: no fornax launcher')
    expect(serverWords(undefined)).toBe('Studio uses the shared Fornax4j server. Other apps on this computer use it too.')
    expect(serverWords(null)).toBe('Studio uses the shared Fornax4j server. Other apps on this computer use it too.')
  })

  it('shows only on the shared server Settings chose', () => {
    expect(showsArea(state())).toBe(true)
    expect(showsArea(state({ choice: 'private', engine: 'studio' }))).toBe(false)
    expect(showsArea(state({ by: 'environment' }))).toBe(false)
    expect(showsArea(null)).toBe(false)
  })

  it('knows the placement only once the read for the newest change answers', () => {
    const before = placement()
    expect(readNow(undefined, undefined)).toBe(false)
    expect(readNow(null, undefined)).toBe(false)
    expect(readNow(before, undefined)).toBe(true)
    expect(readNow(before, before)).toBe(false)
    expect(readNow(placement({ stopped: true }), before)).toBe(true)
    expect(readNow(null, before)).toBe(false)
  })
})

describe('SharedServerView', () => {
  const view = (over: Partial<Parameters<typeof SharedServerView>[0]> = {}) => renderToStaticMarkup(createElement(SharedServerView, {
    state: state(), placement: placement(), known: true, asking: false, onAsk: () => {}, onCancel: () => {}, onStop: () => {}, onStart: () => {}, ...over,
  }))

  it('running, offers Stop server, and says what the last change said', () => {
    const html = view({ state: state({ message: 'Studio joined the shared server again.' }) })
    expect(html).toContain('Stop server')
    expect(html).not.toContain('Start server')
    expect(html).toContain('Studio joined the shared server again.')
  })

  it('offers Start server only when the placement says stopped: true; Stop server when false or absent', () => {
    const buttons = (p: Placement) => {
      const html = view({ placement: p })
      return [html.includes('Start server'), html.includes('Stop server')]
    }
    expect(buttons(placement({ stopped: true }))).toEqual([true, false])
    expect(buttons(placement({ stopped: false }))).toEqual([false, true])
    expect(buttons(placement())).toEqual([false, true])
  })

  it('stopped, offers Start server, and says why it couldn\'t stop when it couldn\'t', () => {
    const stopped = view({ placement: placement({ stopped: true }), state: state({ message: 'Stopped the shared server (pid 4242).' }) })
    expect(stopped).toContain('Start server')
    expect(stopped).toContain('Stopped the shared server (pid 4242).')
    const couldnt = view({ state: state({ message: 'Couldn’t stop the shared server: this Studio’s backend is too old to stop it. A newer Fornax4j Studio can.' }) })
    expect(couldnt).toContain('Stop server')
    expect(couldnt).toContain('A newer Fornax4j Studio can.')
  })

  it('disables its button while a change is under way, from either window', () => {
    expect(view({ state: state({ busy: true, message: 'Switching to Studio’s own server…' }) })).toMatch(/<button[^>]*disabled/)
    expect(view()).not.toMatch(/<button[^>]*disabled/)
  })

  it('disables Stop and Start while the placement is unknown, or being read again', () => {
    for (const p of [undefined, null]) {
      const html = view({ placement: p, known: false })
      expect(html).toContain('Stop server')
      expect(html).toMatch(/<button[^>]*disabled/)
      expect(html).toContain('Checking the shared server…')
    }
    const reading = view({ placement: placement({ stopped: true }), known: false })
    expect(reading).toContain('Start server')
    expect(reading).toMatch(/<button[^>]*disabled/)
    expect(view({ placement: placement({ stopped: true }) })).not.toMatch(/<button[^>]*disabled/)
  })

  it('says why its button waits while the placement is read, unless a change under way already says so', () => {
    expect(view({ known: false })).toContain('Checking the shared server…')
    const busy = view({ known: false, state: state({ busy: true, message: 'Stopping the shared server…' }) })
    expect(busy).not.toContain('Checking the shared server…')
    expect(busy).toContain('Stopping the shared server…')
    expect(view()).not.toContain('Checking the shared server…')
  })
})

describe('SharedServerArea', () => {
  it('shows nothing in a browser, where there is no desktop app to ask', () => {
    expect(renderToStaticMarkup(createElement(SharedServerArea))).toBe('')
  })
})
