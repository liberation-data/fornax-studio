import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Model, Placement } from './api'
import { ImageWindow } from './Image'
import { Song } from './Song'
import { TranscribeWindow } from './Transcribe'
import { VideoWindow } from './Video'

const { studio, placement } = vi.hoisted(() => ({
  studio: { current: {} as Record<string, unknown> },
  placement: { current: undefined as Placement | null | undefined },
}))
vi.mock('./state', () => ({ useStudio: () => studio.current, useFinished: () => () => {} }))
vi.mock('./usePlacement', async original => ({
  ...(await original<typeof import('./usePlacement')>()),
  usePlacement: () => placement.current,
}))

const SERVER = 'http://127.0.0.1:54154'
const image: Model = {
  id: 'image:qwen-image-edit', kind: 'image', name: 'Qwen-Image-Edit 2511', engine: 'stable-diffusion.cpp', available: true,
  sizeBytes: 2 ** 30, parts: [], defaults: {}, loaded: false, inUse: false, loading: false, lastUsed: null, loadSeconds: null,
  stub: false, license: null,
}
const placed = (use: 'server' | 'unsupported' | 'local'): Placement => ({
  placement: use === 'local' ? 'local' : 'server', server: use === 'local' ? null : SERVER, provided: true, valid: true, problem: null,
  local: 'off', features: { image: use },
})
/** The Generate button's markup, from the window's. */
const generate = (html: string) => html.match(/<button[^>]*>Generate<\/button>/)?.[0] ?? ''

describe('a window whose feature the placement has unsupported with a server (fornax-studio#141)', () => {
  beforeEach(() => {
    studio.current = { status: { models: [image], stubs: [], server: SERVER }, chosen: () => image, refresh: () => {}, choose: () => {}, pending: new Set() }
  })

  it('says so, and offers no Generate, while the server still lists the model', () => {
    placement.current = placed('unsupported')
    const html = renderToStaticMarkup(createElement(ImageWindow))
    expect(html).toContain('Not supported in server mode yet.')
    expect(html).toContain(`Studio doesn’t make images on ${SERVER} yet.`)
    expect(generate(html)).toContain('disabled')
  })

  it('says nothing and offers Generate where the feature runs, or before the placement answers', () => {
    for (const p of [placed('local'), undefined, null]) {
      placement.current = p
      const html = renderToStaticMarkup(createElement(ImageWindow))
      expect(html).not.toContain('Not supported in server mode yet.')
      expect(generate(html)).not.toContain('disabled')
    }
  })

  it('says so in the Song and Video windows, and turns their Generate off only then', () => {
    for (const [window, feature, words] of [[Song, 'song', 'songs'], [VideoWindow, 'video', 'videos']] as const) {
      const model = { ...image, id: `${feature}:x`, kind: feature }
      studio.current = { ...studio.current, status: { models: [model], stubs: [], server: SERVER }, chosen: () => model }
      placement.current = { ...placed('unsupported'), features: { [feature]: 'unsupported' } }
      const html = renderToStaticMarkup(createElement(window))
      expect(html).toContain(`Studio doesn’t make ${words} on ${SERVER} yet.`)
      expect(generate(html)).toContain('disabled')
      placement.current = { ...placed('server'), features: { [feature]: 'server' } }
      expect(generate(renderToStaticMarkup(createElement(window)))).not.toContain('disabled')
    }
  })

  it('says so in the Transcribe window, by the placement\'s transcription feature', () => {
    const model = { ...image, id: 'transcription:x', kind: 'transcription' as const }
    studio.current = { ...studio.current, status: { models: [model], stubs: [], server: SERVER }, chosen: () => model }
    placement.current = { ...placed('unsupported'), features: { transcription: 'unsupported' } }
    expect(renderToStaticMarkup(createElement(TranscribeWindow))).toContain(`Studio doesn’t make transcripts on ${SERVER} yet.`)
    placement.current = { ...placed('server'), features: { transcription: 'server' } }
    expect(renderToStaticMarkup(createElement(TranscribeWindow))).not.toContain('Not supported in server mode yet.')
  })
})

describe('a window whose feature the placement runs on a server (fornax-studio#143)', () => {
  beforeEach(() => {
    studio.current = { status: { models: [image], stubs: [], server: SERVER }, chosen: () => image, refresh: () => {}, choose: () => {}, pending: new Set() }
  })

  it('says where the work runs in place of this computer\'s engines, with no notice', () => {
    placement.current = placed('server')
    const html = renderToStaticMarkup(createElement(ImageWindow))
    expect(html).not.toContain('Not supported in server mode yet.')
    expect(html).toContain(`On ${SERVER}: its image models make the image there, and it comes back here.`)
    expect(html).not.toContain('in the JVM')
    placement.current = placed('local')
    expect(renderToStaticMarkup(createElement(ImageWindow))).toContain('stable-diffusion.cpp, in the JVM.')
  })

  it('says so in the Song window', () => {
    const model = { ...image, id: 'song:x', kind: 'song' as const }
    studio.current = { ...studio.current, status: { models: [model], stubs: [], server: SERVER }, chosen: () => model }
    placement.current = { ...placed('server'), features: { song: 'server' } }
    const html = renderToStaticMarkup(createElement(Song))
    expect(html).toContain(`On ${SERVER}: its song models write the song there, and it comes back here.`)
    expect(html).not.toContain('in the JVM')
    // the backend sends a server the style, lyrics, length, steps and seed alone
    expect(html).toContain('A server takes no BPM or key: put the tempo and key in the style.')
  })

  it('in Transcribe, says so and offers word times from a Whisper model there (fornax-studio#150)', () => {
    const model = { ...image, id: 'transcription:whisper-base.en', kind: 'transcription' as const, engine: 'whisper.cpp' }
    studio.current = { ...studio.current, status: { models: [model], stubs: [], server: SERVER }, chosen: () => model }
    placement.current = { ...placed('server'), features: { transcription: 'server' } }
    const html = renderToStaticMarkup(createElement(TranscribeWindow))
    expect(html).toContain(`Speech to text on ${SERVER}: its transcription models hear the recording there.`)
    expect(html).not.toContain('Not from')
    expect(html).toContain('When each word starts and ends.')
    expect(html).toMatch(/<input [^>]*type="checkbox"(?![^>]*disabled)[^>]*\/><span class="desk-check-text"><label [^>]*>Word times</)
    expect(html).not.toContain('in the JVM')
  })

  it('in Transcribe, still says base.en hears English only where the listing doesn\'t time its words (fornax-studio#150)', () => {
    const model = { ...image, id: 'transcription:whisper-base.en', name: 'base.en', kind: 'transcription' as const, engine: 'whisper.cpp' }
    const timing = { ...model, id: 'transcription:other', capabilities: ['transcription', 'word_times'] }
    studio.current = { ...studio.current, status: { models: [model, timing], stubs: [], server: SERVER }, chosen: () => model }
    placement.current = { ...placed('server'), features: { transcription: 'server' } }
    const html = renderToStaticMarkup(createElement(TranscribeWindow))
    expect(html).toContain('base.en hears English only.')
    expect(html).toContain('base.en gives the text only.')
  })

  it('in Transcribe, offers LFM3-Audio\'s languages on this computer, and says a server detects it (fornax4j#660)', () => {
    const languages = [{ code: 'de', name: 'German' }, { code: 'ja', name: 'Japanese' }]
    const model = { ...image, id: 'transcription:lfm3-audio', name: 'LFM3-Audio', kind: 'transcription' as const, engine: 'llama.cpp',
      defaults: { words: false, languages } }
    studio.current = { ...studio.current, status: { models: [model], stubs: [], server: null }, chosen: () => model }
    placement.current = placed('local')
    const here = renderToStaticMarkup(createElement(TranscribeWindow))
    expect(here).toContain('The language spoken, or Automatic for LFM3-Audio to detect it.')
    const languageButton = (html: string) => html.match(/<button [^>]*class="desk-popup-button"[^>]*><span [^>]*>Automatic</)?.[0] ?? ''
    expect(languageButton(here)).not.toBe('')
    expect(languageButton(here)).not.toContain('disabled')
    expect(here).not.toContain('placeholder="Detect"')   // a list, not Whisper's code field
    studio.current = { ...studio.current, status: { models: [model], stubs: [], server: SERVER } }
    placement.current = { ...placed('server'), features: { transcription: 'server' } }
    const there = renderToStaticMarkup(createElement(TranscribeWindow))
    expect(there).toContain('LFM3-Audio takes a language on this computer, not yet on a Fornax4j server: there it detects the language itself.')
    expect(languageButton(there)).toContain('disabled')
  })
})

