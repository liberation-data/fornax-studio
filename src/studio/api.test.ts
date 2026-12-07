import { afterEach, describe, expect, it, vi } from 'vitest'
import { lookupModel, planPull } from './api'

describe('planPull', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('throws a refused plan with the backend\'s failure, so the sheet can ask for a token', async () => {
    const failure = { id: 'video:ltx', reason: 'ACCESS_DENIED', message: 'gated', termsUrl: 'https://huggingface.co/x', error: 'gated' }
    vi.stubGlobal('fetch', async () => Response.json(failure, { status: 403 }))
    const e = (await planPull('video:ltx').catch((x: unknown) => x)) as Error & { failure: typeof failure }
    expect(e.message).toBe('gated')
    expect(e.failure).toMatchObject({ reason: 'ACCESS_DENIED', termsUrl: 'https://huggingface.co/x' })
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

  it('calls a 400 without a reason INVALID, and a reply that isn\'t JSON IO, by its status', async () => {
    expect((await refusal(400, { error: 'Q4 matches several models' })).failure).toMatchObject({ reason: 'INVALID', message: 'Q4 matches several models' })
    vi.stubGlobal('fetch', async () => new Response('Bad Gateway', { status: 502, statusText: 'Bad Gateway' }))
    const e = (await lookupModel('org/name').catch((x: unknown) => x)) as Error & { failure: { reason: string } }
    expect(e.message).toBe('502 Bad Gateway')
    expect(e.failure.reason).toBe('IO')
  })
})
