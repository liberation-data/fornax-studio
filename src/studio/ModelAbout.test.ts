import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadModelAbout, saveModelNotes } from './api'
import type { ModelAbout } from './api'
import { AboutView, ModelAboutPanel, agoWords, draftAfterSave, savingWords, usageWords } from './ModelAbout'

const NOW = Date.parse('2026-12-10T12:00:00Z')
const about = (extra: Partial<ModelAbout> = {}): ModelAbout => ({
  key: 'qwen3-vl-4b', description: null, descriptionProblem: null, notes: '', usage: null, ...extra,
})
const view = (a: ModelAbout, draft = a.notes, saving: Parameters<typeof savingWords>[0] = null) =>
  renderToStaticMarkup(createElement(AboutView, { about: a, draft, saving, onDraft: () => {}, onSave: () => {}, now: NOW }))

afterEach(() => vi.unstubAllGlobals())

describe('how long ago a model was used', () => {
  it('says it in the largest unit that fits', () => {
    const ago = (seconds: number) => agoWords(new Date(NOW - seconds * 1000).toISOString(), NOW)
    expect(ago(5)).toBe('just now')
    expect(ago(5 * 60)).toBe('5 minutes ago')
    expect(ago(3 * 3600)).toBe('3 hours ago')
    expect(ago(30 * 3600)).toBe('yesterday')
    expect(ago(3 * 7 * 86400)).toBe('3 weeks ago')
    expect(ago(400 * 86400)).toBe('last year')
  })

  it('says a time it can\'t read as it is, and a time ahead of now as just now', () => {
    expect(agoWords('soon', NOW)).toBe('soon')
    expect(agoWords(new Date(NOW + 60_000).toISOString(), NOW)).toBe('just now')
  })
})

describe('a model\'s usage', () => {
  const used = (extra: Partial<NonNullable<ModelAbout['usage']>> = {}) =>
    ({ uses: 12, lastUsed: new Date(NOW - 2 * 3600_000).toISOString(), tokensPerSecond: 41.5, firstTokenSeconds: 0.32, ...extra })

  it('says how often, how lately, and how fast', () => {
    expect(usageWords(used(), NOW)).toBe('Used 12 times, last 2 hours ago · 41.5 tok/s · first token 320 ms')
  })

  it('says once, and leaves out a speed it has no figure for (an image model\'s)', () => {
    expect(usageWords(used({ uses: 1, tokensPerSecond: null, firstTokenSeconds: null }), NOW)).toBe('Used once, last 2 hours ago')
  })

  it('leaves out a speed that is zero rather than drawing a dash', () => {
    expect(usageWords(used({ tokensPerSecond: 0 }), NOW)).toBe('Used 12 times, last 2 hours ago · first token 320 ms')
  })

  it('leaves out a first-token time it can\'t read rather than drawing a dash', () => {
    expect(usageWords(used({ firstTokenSeconds: Number.NaN }), NOW)).toBe('Used 12 times, last 2 hours ago · 41.5 tok/s')
  })

  it('says a model not used yet', () => {
    expect(usageWords(null, NOW)).toBe('Not used here yet.')
    expect(usageWords(used({ uses: 0 }), NOW)).toBe('Not used here yet.')
  })
})

describe('what Studio keeps about a model (fornax-studio#191)', () => {
  it('shows the card\'s summary with a link to the card', () => {
    const html = view(about({ description: { text: 'A vision model.', repo: 'Qwen/Qwen3-VL-4B', url: 'https://huggingface.co/Qwen/Qwen3-VL-4B' } }))
    expect(html).toContain('<p class="studio-model-description">A vision model. <a class="desk-link" href="https://huggingface.co/Qwen/Qwen3-VL-4B" target="_blank" rel="noreferrer">Model card</a></p>')
  })

  it('says why there is no description yet, and nothing where the card has none', () => {
    expect(view(about({ descriptionProblem: 'the Hub couldn\'t be reached' }))).toContain('No description yet: the Hub couldn&#x27;t be reached')
    expect(view(about())).not.toContain('studio-model-description')
    expect(view(about())).not.toContain('No description yet')
  })

  it('shows the usage line and the notes as being written, with where they are kept or how saving went', () => {
    const html = view(about({ notes: 'kept' }), 'being written')
    expect(html).toContain('Not used here yet.')
    expect(html).toContain('>Your notes</label>')
    expect(html).toContain('maxLength="10000"')
    expect(html).toContain('>being written</textarea>')
    expect(html).toContain('Kept by Studio, for every kind of this model.')
    expect(view(about(), '', 'saving')).toContain('Saving…')
    expect(view(about(), '', 'saved')).toContain('Saved.')
    expect(view(about(), '', { failed: 'notes are at most 10000 characters' })).toContain('Not saved: notes are at most 10000 characters')
  })

  it('ties how saving went to the notes field, and announces it', () => {
    const html = view(about(), '', 'saved')
    const help = html.match(/aria-describedby="([^"]+)"/)?.[1]
    expect(help).toBeTruthy()
    expect(html).toContain(`<span id="${help}" class="desk-help" role="status">Saved.</span>`)
  })

  it('takes the notes as kept once saved, but keeps what was written since', () => {
    expect(draftAfterSave('hi ', 'hi ', 'hi')).toBe('hi')
    expect(draftAfterSave('hi there', 'hi ', 'hi')).toBe('hi there')
  })

  it('says it is reading until the backend answers', () => {
    expect(renderToStaticMarkup(createElement(ModelAboutPanel, { id: 'chat:a' }))).toContain('Reading what Studio keeps about it…')
  })
})

describe('the about and notes routes', () => {
  it('reads what is kept by the model\'s id, and nothing from a backend older than them', async () => {
    const asked: string[] = []
    vi.stubGlobal('fetch', async (url: string) => {
      asked.push(url)
      return Response.json(about())
    })
    expect(await loadModelAbout('chat:org/repo/f.gguf')).toEqual(about())
    expect(asked).toEqual(['/api/models/about?id=chat%3Aorg%2Frepo%2Ff.gguf'])
    vi.stubGlobal('fetch', async () => new Response('', { status: 404 }))
    expect(await loadModelAbout('chat:a')).toBeNull()
  })

  it('says a failed read in the backend\'s words, rather than drawing nothing', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ error: 'the store couldn\'t be read' }, { status: 500 }))
    await expect(loadModelAbout('chat:a')).rejects.toThrow('the store couldn\'t be read')
  })

  it('saves the notes, and says a refusal in the backend\'s words', async () => {
    let sent: unknown = null
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      sent = JSON.parse(String(init.body))
      return Response.json(about({ notes: 'hi' }))
    })
    expect((await saveModelNotes('chat:a', 'hi')).notes).toBe('hi')
    expect(sent).toEqual({ id: 'chat:a', notes: 'hi' })
    vi.stubGlobal('fetch', async () => Response.json({ error: 'notes are at most 10000 characters' }, { status: 400 }))
    await expect(saveModelNotes('chat:a', 'x')).rejects.toThrow('notes are at most 10000 characters')
  })
})
