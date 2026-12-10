import { describe, expect, it, vi } from 'vitest'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { external, keepOnPage } = require('./external-links.cjs')

const HOME = 'http://localhost:51800'

/** A webContents with only what keepOnPage uses, keeping the handlers it is given. */
const contents = () => {
  const on = {}
  return { on: (name, fn) => { on[name] = fn }, setWindowOpenHandler: fn => { on.open = fn }, handlers: on }
}

describe('links out of Studio (#69)', () => {
  it('lets only web and mail addresses leave', () => {
    expect(['https://a.b/c', 'http://a.b', 'mailto:x@a.b'].map(external)).toEqual([true, true, true])
    expect(['javascript:alert(1)', 'file:///etc/passwd', 'vscode://x', 'data:text/html,x', '/models', ''].map(external))
      .toEqual([false, false, false, false, false, false])
  })

  it('opens a new window\'s web address in the system browser, never in Studio, and drops any other', () => {
    const wc = contents(), opened = vi.fn()
    keepOnPage(wc, HOME, opened)
    expect(wc.handlers.open({ url: 'https://example.com' })).toEqual({ action: 'deny' })
    expect(wc.handlers.open({ url: 'javascript:alert(1)' })).toEqual({ action: 'deny' })
    expect(opened.mock.calls).toEqual([['https://example.com']])
  })

  it('keeps the window on Studio\'s page: a navigation away is stopped, and a web one opened outside', () => {
    const wc = contents(), opened = vi.fn()
    keepOnPage(wc, HOME, opened)
    const go = url => { const event = { preventDefault: vi.fn() }; wc.handlers['will-navigate'](event, url); return event.preventDefault.mock.calls.length }
    expect([go(`${HOME}/?open=chat`), go(HOME)]).toEqual([0, 0])
    expect([go('https://example.com'), go('file:///etc/passwd'), go('http://localhost:51800@evil.com/')]).toEqual([1, 1, 1])
    expect(opened.mock.calls).toEqual([['https://example.com'], ['http://localhost:51800@evil.com/']])
  })
})
