import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Logs, noLogWords } from './Logs'

const bridge = () => ({ version: 1, send: () => {}, onMessage: () => () => {}, token: () => null })

afterEach(() => vi.unstubAllGlobals())

describe('Logs with no log to show (fornax-studio#266)', () => {
  it('says the host doesn\'t share the log when hosted, and is a browser only when it is one', () => {
    expect(noLogWords(true)).toBe('This workspace’s host doesn’t share the server’s log.')
    expect(noLogWords(true)).not.toContain('browser')
    expect(noLogWords(false)).toContain('this is a browser')
  })

  it('tells a hosted page the host\'s case, not the browser\'s', () => {
    vi.stubGlobal('window', {})
    vi.stubGlobal('deskHost', bridge())
    const html = renderToStaticMarkup(createElement(Logs))
    expect(html).toContain('host doesn’t share the server’s log')
    expect(html).not.toContain('this is a browser')
  })

  it('tells a plain browser page it is a browser', () => {
    vi.stubGlobal('window', {})
    expect(renderToStaticMarkup(createElement(Logs))).toContain('this is a browser')
  })

  it('hosted with logs to share, asks the host for them rather than saying it shares none', () => {
    vi.stubGlobal('window', {})
    vi.stubGlobal('deskHost', { ...bridge(), logs: { sources: async () => [], start: async () => null, stop: () => {}, older: async () => null, onLines: () => () => {} } })
    const html = renderToStaticMarkup(createElement(Logs))
    expect(html).toContain('Asking the host for its logs')
    expect(html).not.toContain('doesn’t share')
  })
})
