import { afterEach, describe, expect, it, vi } from 'vitest'
import { estimateContexts, loadModel, lookupModel, pinModel, planPull } from './api'

describe('planPull', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('throws a refused plan with the backend\'s failure, so the sheet can ask for a token', async () => {
    const failure = { id: 'video:ltx', reason: 'ACCESS_DENIED', message: 'gated', termsUrl: 'https://huggingface.co/x', error: 'gated' }
    vi.stubGlobal('fetch', async () => Response.json(failure, { status: 403 }))
    const e = (await planPull('video:ltx').catch((x: unknown) => x)) as Error & { failure: typeof failure }
    expect(e.message).toBe('gated')
    expect(e.failure).toMatchObject({ reason: 'ACCESS_DENIED', termsUrl: 'https://huggingface.co/x' })
  })

  it('gives a refusal without words, or with words that aren\'t a string, words to show', async () => {
    for (const message of [undefined, 42, { html: '<b>x</b>' }]) {
      vi.stubGlobal('fetch', async () => Response.json({ id: 'x', reason: 'TOKEN_REFUSED', message }, { status: 403 }))
      const e = (await planPull('x').catch((x: unknown) => x)) as Error & { failure: { reason: string; message: unknown } }
      expect(e.failure.reason).toBe('TOKEN_REFUSED')
      expect(typeof e.failure.message).toBe('string')
      expect(e.failure.message).toBe(e.message)
    }
  })

  it('throws the status when the reply is not JSON', async () => {
    vi.stubGlobal('fetch', async () => new Response('Bad Gateway', { status: 502, statusText: 'Bad Gateway' }))
    await expect(planPull('x')).rejects.toThrow('502 Bad Gateway')
  })
})

describe('lookupModel', () => {
  afterEach(() => vi.unstubAllGlobals())

  const refusal = async (status: number, body: unknown) => {
    vi.stubGlobal('fetch', async () => Response.json(body, { status }))
    return (await lookupModel('org/name:Q4_K_M').catch((x: unknown) => x)) as Error & { failure: { id: string; reason: string; message: string; termsUrl?: string } }
  }

  it('throws the backend\'s refusal with its reason, in its words', async () => {
    const gated = await refusal(403, { id: 'org/name:Q4_K_M', reason: 'ACCESS_DENIED', message: 'gated', error: 'gated', termsUrl: 'https://huggingface.co/org/name' })
    expect(gated.failure).toMatchObject({ reason: 'ACCESS_DENIED', message: 'gated', termsUrl: 'https://huggingface.co/org/name' })
    const notGguf = await refusal(422, { error: 'org/name has no GGUF model', reason: 'NOT_GGUF' })
    expect(notGguf.message).toBe('org/name has no GGUF model')
    expect(notGguf.failure).toMatchObject({ id: 'org/name:Q4_K_M', reason: 'NOT_GGUF', message: 'org/name has no GGUF model' })
  })

  it('gives a refusal with words that aren\'t a string its status instead', async () => {
    const e = await refusal(403, { reason: 'TOKEN_REFUSED', message: { html: '<b>x</b>' } })
    expect(e.failure).toMatchObject({ reason: 'TOKEN_REFUSED' })
    expect(e.failure.message).toMatch(/^403/)
  })

  it('calls a 400 without a reason INVALID, and a reply that isn\'t JSON IO, by its status', async () => {
    expect((await refusal(400, { error: 'Q4 matches several models' })).failure).toMatchObject({ reason: 'INVALID', message: 'Q4 matches several models' })
    vi.stubGlobal('fetch', async () => new Response('Bad Gateway', { status: 502, statusText: 'Bad Gateway' }))
    const e = (await lookupModel('org/name').catch((x: unknown) => x)) as Error & { failure: { reason: string } }
    expect(e.message).toBe('502 Bad Gateway')
    expect(e.failure.reason).toBe('IO')
  })
})

describe('a load, pin and estimate with a context size', () => {
  afterEach(() => vi.unstubAllGlobals())
  const sent = (answer: unknown) => {
    const bodies: [string, unknown][] = []
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      bodies.push([url, JSON.parse(String(init.body))])
      return Response.json(answer)
    })
    return bodies
  }

  it('sends the size where one is chosen, and none where not, as before', async () => {
    const bodies = sent({ loadSeconds: 1, pinned: true })
    await loadModel('chat:q', 32768)
    await loadModel('chat:q')
    await pinModel('chat:q', true, 40960)
    await pinModel('chat:q', true)
    await pinModel('chat:q', false, 40960)
    expect(bodies).toEqual([
      ['/api/models/load', { id: 'chat:q', contextLength: 32768 }],
      ['/api/models/load', { id: 'chat:q' }],
      ['/api/models/pin', { id: 'chat:q', contextLength: 40960 }],
      ['/api/models/pin', { id: 'chat:q' }],
      ['/api/models/unpin', { id: 'chat:q' }],
    ])
  })

  it('asks the estimate for the sizes, and answers its estimates', async () => {
    const estimate = { contextLength: 8192, memoryBytes: 1, fits: true, budgetBytes: 2, availableBytes: 2, reason: null }
    const bodies = sent({ estimates: [estimate] })
    expect(await estimateContexts('chat:q', [8192])).toEqual([estimate])
    expect(bodies).toEqual([['/api/models/estimate', { id: 'chat:q', contextLengths: [8192] }]])
  })
})
