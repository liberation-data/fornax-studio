import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { stopSharedServer } from './api'
import type { Placement, StopResult } from './api'
import type { ServerChoiceState } from './ServerChoice'
import { resumed, serverWords, startShared, SharedServerArea, staysStopped, STOP_ASK, stopShared, stopWords } from './SharedServer'

const state = (s: Partial<ServerChoiceState> = {}): ServerChoiceState => ({ choice: 'shared', engine: 'shared', by: 'settings', held: false, ...s })
const result = (r: Partial<StopResult>): StopResult => ({ outcome: 'stopped', pid: 4242, reason: 'stopped it', ...r })

afterEach(() => { vi.unstubAllGlobals() })

describe('stopSharedServer', () => {
  it('posts to the backend\'s stop route through the studio\'s server, as every request goes, and reads its answer', async () => {
    const asked: [string, RequestInit | undefined][] = []
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      asked.push([url, init])
      return Response.json({ outcome: 'not_running', pid: null, reason: 'no shared server runs' })
    })
    expect(await stopSharedServer()).toEqual({ outcome: 'not_running', pid: null, reason: 'no shared server runs' })
    expect(asked).toHaveLength(1)
    expect(asked[0]?.[0]).toBe('/api/server/stop')
    expect(asked[0]?.[1]?.method).toBe('POST')
  })

  it('fails with the backend\'s words, or its status, as an older backend without the route answers', async () => {
    vi.stubGlobal('fetch', async () => new Response('', { status: 404, statusText: 'Not Found' }))
    await expect(stopSharedServer()).rejects.toThrow('404 Not Found')
  })
})

describe('the words', () => {
  it('asks first, naming what other apps lose, with Stop server repeating the verb', () => {
    expect(STOP_ASK).toEqual({ title: 'Stop the shared server?', message: 'Other apps using it lose their models too.', confirmLabel: 'Stop server', cancelLabel: 'Cancel' })
  })

  it('says each outcome, with the reason when it couldn\'t stop', () => {
    expect(stopWords(result({}))).toBe('Stopped the shared server (pid 4242).')
    expect(stopWords(result({ pid: null }))).toBe('Stopped the shared server.')
    expect(stopWords(result({ outcome: 'not_running', pid: null }))).toBe('The shared server wasn’t running.')
    expect(stopWords(result({ outcome: 'could_not_stop', reason: 'its pid didn\'t prove itself' }))).toBe('Couldn’t stop the shared server: its pid didn\'t prove itself')
    expect([staysStopped(result({})), staysStopped(result({ outcome: 'not_running' })), staysStopped(result({ outcome: 'could_not_stop' }))]).toEqual([true, true, false])
  })

  it('says the server is stopped, with no address, while held; else where it is, or why it couldn\'t be joined', () => {
    const placement = (p: Partial<Placement> = {}): Placement => ({
      placement: 'server', server: 'http://127.0.0.1:54154', provided: true, valid: true, problem: null, local: 'off', features: {}, shared: true, ...p,
    })
    expect(serverWords(state({ held: true }), placement())).toBe('The shared server is stopped. Studio won’t start it again until you start it here.')
    expect(serverWords(state(), placement())).toContain('at http://127.0.0.1:54154')
    expect(serverWords(state(), placement({ notJoined: 'no fornax launcher' }))).toBe('Studio couldn’t join the shared server: no fornax launcher')
    expect(serverWords(state(), undefined)).toBe('Studio uses the shared Fornax4j server. Other apps on this computer use it too.')
  })
})

describe('stopShared', () => {
  /** The desktop app, recording what it was asked, and the backend's stop route as a stand-in. */
  const app = (over: { hold?: ServerChoiceState | null; resume?: ServerChoiceState | null } = {}) => {
    const calls: string[] = []
    const kept: (ServerChoiceState | null)[] = []
    return {
      calls, kept, keep: (s: ServerChoiceState | null) => { kept.push(s) },
      native: {
        holdShared: async () => { calls.push('hold'); return over.hold === undefined ? state({ held: true }) : over.hold },
        resumeShared: async () => { calls.push('resume'); return over.resume === undefined ? state() : over.resume },
      },
    }
  }

  it('holds Studio off the server before asking the backend to stop it, and stays held once it has gone', async () => {
    const a = app()
    const stop = vi.fn(async () => { a.calls.push('stop'); return result({}) })
    expect(await stopShared(a.native, stop, a.keep)).toBe('Stopped the shared server (pid 4242).')
    expect(a.calls).toEqual(['hold', 'stop'])
    expect(a.kept).toEqual([state({ held: true })])
    const b = app()
    expect(await stopShared(b.native, async () => result({ outcome: 'not_running', pid: null }), b.keep)).toBe('The shared server wasn’t running.')
    expect(b.calls).toEqual(['hold'])
  })

  it('goes back to a server it couldn\'t stop, or couldn\'t ask, saying why', async () => {
    const a = app()
    expect(await stopShared(a.native, async () => result({ outcome: 'could_not_stop', reason: 'systemctl refused' }), a.keep))
      .toBe('Couldn’t stop the shared server: systemctl refused')
    expect(a.calls).toEqual(['hold', 'resume'])
    expect(a.kept).toEqual([state({ held: true }), state()])
    const b = app()
    expect(await stopShared(b.native, async () => { throw new Error('404 Not Found') }, b.keep)).toBe('Couldn’t stop the shared server: 404 Not Found')
    expect(b.calls).toEqual(['hold', 'resume'])
  })

  it('asks the backend nothing when Studio couldn\'t be held off the server', async () => {
    const stop = vi.fn(async () => result({}))
    const a = app({ hold: state({ held: true, failed: 'Fornax needs Java 25.' }) })
    expect(await stopShared(a.native, stop, a.keep)).toBe('Couldn’t stop the shared server: Fornax needs Java 25.')
    const b = app({ hold: null })
    expect(await stopShared(b.native, stop, b.keep)).toBe('Couldn’t stop the shared server: the desktop app refused.')
    expect(stop).not.toHaveBeenCalled()
  })

  it('starts it again with Start server, saying so, or why the backend didn\'t start, never both', async () => {
    const a = app()
    expect(await startShared(a.native.resumeShared, a.keep)).toBe('Now using the shared server')
    expect(a.kept).toEqual([state()])
    const b = app({ resume: state({ failed: 'port taken' }) })
    expect(await startShared(b.native.resumeShared, b.keep)).toBe('Studio’s backend didn’t start again: port taken The Logs window has more.')
    const c = app({ resume: null })
    expect(await startShared(c.native.resumeShared, c.keep)).toBe('Couldn’t start the shared server: the desktop app refused.')
  })

  it('says both when it couldn\'t stop the server and the backend didn\'t start again on it', async () => {
    const a = app({ resume: state({ failed: 'port taken' }) })
    expect(await resumed(a.native.resumeShared, 'Couldn’t stop the shared server: systemctl refused', a.keep))
      .toBe('Couldn’t stop the shared server: systemctl refused Studio’s backend didn’t start again: port taken')
  })
})

describe('SharedServerArea', () => {
  it('shows nothing in a browser, where the desktop app can\'t hold Studio off the server', () => {
    expect(renderToStaticMarkup(createElement(SharedServerArea))).toBe('')
  })
})
