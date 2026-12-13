import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Logs, noLogWords } from './Logs'
import { dockFor, hasLogs } from './App'

const bridge = () => ({ version: 1, send: () => {}, onMessage: () => () => {}, token: () => null })
const logs = { sources: async () => [], start: async () => null, stop: () => {}, older: async () => null, onLines: () => () => {} }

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
    vi.stubGlobal('deskHost', { ...bridge(), logs })
    const html = renderToStaticMarkup(createElement(Logs))
    expect(html).toContain('Asking the host for its logs')
    expect(html).not.toContain('doesn’t share')
  })

  it('in the desktop app, shows its own log with the Source filter and Open File, whatever a host shares', () => {
    vi.stubGlobal('deskHost', { ...bridge(), logs })
    const own = { start: async () => null, stop: () => {}, older: async () => null, open: async () => '', onLines: () => () => {}, onBackend: () => () => {} }
    vi.stubGlobal('window', { studioNative: { logs: own } })
    const html = renderToStaticMarkup(createElement(Logs))
    expect(html).toContain('Every source')
    expect(html).toContain('Open File')
    expect(html).not.toContain('Asking the host')
  })
})

describe('Logs in the dock (fornax-studio#266)', () => {
  const logsIn = (hosted: boolean) => dockFor(hosted, hasLogs(hosted)).some(entry => entry.type === 'item' && entry.id === 'logs')

  it('hosted, is there when the host shares logs, and not when it shares none', () => {
    vi.stubGlobal('window', {})
    vi.stubGlobal('deskHost', bridge())
    expect(logsIn(true)).toBe(false)
    vi.stubGlobal('deskHost', { ...bridge(), logs })
    expect(logsIn(true)).toBe(true)
  })

  it('in the desktop app, is there with its own log, and in a browser not, whatever a host shares', () => {
    vi.stubGlobal('deskHost', { ...bridge(), logs })
    vi.stubGlobal('window', {})
    expect(logsIn(false)).toBe(false)
    vi.stubGlobal('window', { studioNative: { logs: {} } })
    expect(logsIn(false)).toBe(true)
  })
})
