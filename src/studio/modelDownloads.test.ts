import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Placement, PullPlan } from './api'
import { getModelsIn, localDownloads, serverDownloads } from './modelDownloads'

const SERVER = 'https://fornax.example:8443'

const placement = (p: Partial<Placement> = {}): Placement => ({
  placement: 'server', server: SERVER, provided: true, valid: true, problem: null, local: 'on', features: { pull: 'server' }, ...p,
})

const plan = (p: Partial<PullPlan> = {}): PullPlan => ({
  id: 'qwen3-4b', complete: false, bytesToDownload: 2 * 2 ** 30, bytesTotal: 2 * 2 ** 30, freeBytes: 10 * 2 ** 30, license: null, gated: false, ...p,
})

const where = (mode: ReturnType<typeof getModelsIn>) => ('on' in mode ? mode.on.server ?? 'here' : `off: ${mode.off}`)

describe('getModelsIn', () => {
  it('is this computer\'s, as it was, with no server', () => {
    expect(getModelsIn(placement({ placement: 'local', server: null, features: { pull: 'local' } }), false)).toEqual({ on: localDownloads })
    expect(getModelsIn(null, false)).toEqual({ on: localDownloads })
  })

  it('goes to the server when it downloads on request, hosted or not', () => {
    expect(where(getModelsIn(placement(), false))).toBe(SERVER)
    expect(where(getModelsIn(placement(), true))).toBe(SERVER)
  })

  it('is off hosted where the server doesn\'t download, naming the server as the desktop app does', () => {
    expect(getModelsIn(placement({ features: { pull: 'off' } }), true))
      .toEqual({ off: `${SERVER} manages its own models: it doesn't download them on request.` })
    expect(where(getModelsIn(placement({ features: { pull: 'unsupported' } }), true))).toBe('off: Getting models isn\'t supported with a Fornax4j server yet.')
  })

  it('says nothing hosted with no server to download to, or a backend that doesn\'t say', () => {
    expect(getModelsIn(null, true)).toEqual({ off: null })
    expect(getModelsIn(placement({ placement: 'local', server: null, local: 'off', features: { pull: 'local' } }), true)).toEqual({ off: null })
  })

  it('is off in the desktop app too, naming the server, where the server doesn\'t download on request', () => {
    expect(getModelsIn(placement({ features: { pull: 'off' } }), false))
      .toEqual({ off: `${SERVER} manages its own models: it doesn't download them on request.` })
    expect(where(getModelsIn(placement({ features: { pull: 'unsupported' } }), false))).toBe('off: Getting models isn\'t supported with a Fornax4j server yet.')
  })
})

describe('where the files go', () => {
  it('here, says the size against the free disk, and gives the Hub this computer\'s token', () => {
    expect(localDownloads.sizeWords(plan())).toBe('2.00\u00a0GB to download, 10.0\u00a0GB free.')
    expect(localDownloads.tooBig(plan({ freeBytes: 1 }))).toBe(true)
    expect(localDownloads.hubToken).toBe(true)
  })

  it('on a server, leaves the room to the server, and its token too', () => {
    const there = serverDownloads(SERVER)
    expect(there.sizeWords(plan({ bytesTotal: -1, freeBytes: -1 }))).toBe(`It downloads to ${SERVER}, which checks its free disk before it starts.`)
    expect(there.sizeWords(plan({ freeBytes: -1 }))).toBe(`2.00\u00a0GB to download to ${SERVER}, which checks its free disk first.`)
    expect(there.tooBig(plan({ freeBytes: -1 }))).toBe(false)
    expect(there.hubToken).toBe(false)
  })
})

describe('one download path', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('asks the backend the same routes wherever the files go: it sends each where models run', async () => {
    const asked: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      asked.push(`${init?.method ?? 'GET'} ${url} ${init?.body ?? ''}`.trim())
      return new Response(url.endsWith('/catalogue') ? '{"models": []}' : '{"cancelled": true}', { status: 200 })
    }))
    for (const d of [localDownloads, serverDownloads(SERVER)]) {
      await d.catalogue()
      await d.cancel('org/repo:Q4_K_M')
    }
    expect(asked).toEqual([
      'GET /api/catalogue', 'POST /api/models/pull/cancel {"id":"org/repo:Q4_K_M"}',
      'GET /api/catalogue', 'POST /api/models/pull/cancel {"id":"org/repo:Q4_K_M"}',
    ])
  })
})
