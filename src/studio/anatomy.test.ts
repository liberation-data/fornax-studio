import { Fragment, createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PLATE, SMALL_LEAST, SMALL_NAME_BELOW, cells, count, edgeToward, flowWords, layout, onDiskWords, originWords, spine, study, subtitle, tokenizerWords } from './anatomyLayout'
import type { Box } from './anatomyLayout'
import { AnatomySmall, AnatomyView, SmallPlate, loadedKey, openAnatomy, anatomyTitle } from './Anatomy'
import { loadAnatomy } from './api'
import { anatomySvg } from './anatomySvg'
import { LTX_TUNE, QWEN } from './anatomyFixtures'

const overlap = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

describe('a set\'s plate', () => {
  it('runs its spine along the longest chain, prompt to frames', () => {
    expect(spine(LTX_TUNE).map(p => p.id)).toEqual(['llm', 'diffusion_model', 'upscaler', 'vae'])
  })

  it('turns the spine down at the edge, and hangs a branch under the part that feeds it', () => {
    const c = cells(LTX_TUNE, 3)
    expect(Object.fromEntries(c)).toEqual({
      llm: { row: 0, col: 0 }, diffusion_model: { row: 0, col: 1 }, upscaler: { row: 0, col: 2 },
      vae: { row: 1, col: 2 }, audio_vae: { row: 1, col: 1 },
    })
  })

  it('keeps every part clear of the others, inside the width, at any width it opens at', () => {
    for (const width of [700, 1000, 1180]) {
      const plate = layout(LTX_TUNE, width)
      const boxes = plate.parts.map(p => p.box)
      boxes.forEach((a, i) => boxes.slice(i + 1).forEach(b => expect(overlap(a, b)).toBe(false)))
      boxes.forEach(b => expect(b.x >= 0 && b.x + b.w <= width).toBe(true))
      plate.parts.forEach(p => expect(p.note.x >= 0 && p.note.x + p.note.width <= width).toBe(true))
    }
  })

  it('puts the prompt left of the text encoder, Frames beside the video VAE, and Soundtrack under the audio VAE, where the video VAE is beside it', () => {
    const plate = layout(LTX_TUNE, 1180)
    const box = (id: string) => plate.parts.find(p => p.part.id === id)?.box as Box
    const end = (id: string) => plate.ends.find(e => e.end.id === id)?.at
    expect(end('prompt')?.x).toBeLessThan(box('llm').x)
    expect(end('frames')?.x).toBeGreaterThan(box('vae').x + box('vae').w)
    expect(end('soundtrack')?.y).toBeGreaterThan(box('audio_vae').y + box('audio_vae').h)
    expect(plate.flows).toHaveLength(LTX_TUNE.edges.length)
  })

  it('hangs the first row\'s notes above it and the rest below, the last column\'s flush right', () => {
    const plate = layout(LTX_TUNE, 1180)
    const note = (id: string) => plate.parts.find(p => p.part.id === id)?.note
    expect([note('llm')?.band, note('upscaler')?.band, note('vae')?.band]).toEqual(['above', 'above', 'below'])
    expect([note('llm')?.align, note('upscaler')?.align]).toEqual(['start', 'end'])
  })

  it('stacks the notes of two lower rows in one column, rather than over each other', () => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g']
    const chain = { ...LTX_TUNE, parts: ids.map(id => ({ ...LTX_TUNE.parts[0]!, id, label: id })),
      edges: [{ from: 'prompt', to: 'a' }, ...ids.slice(1).map((id, i) => ({ from: ids[i]!, to: id })), { from: 'g', to: 'frames' }] }
    const plate = layout(chain, 1180)
    const below = plate.parts.filter(p => p.note.band === 'below')
    const column = below.filter(p => p.col === 0).sort((x, y) => x.row - y.row)
    expect(column.map(p => p.part.id)).toEqual(['f', 'g'])
    const [upper, lower] = column.map(p => p.note.anchor.y) as [number, number]
    expect(lower - upper).toBeGreaterThanOrEqual(PLATE.noteBand)
    expect(plate.height).toBeGreaterThanOrEqual(lower + PLATE.noteBand)
  })

  it('makes room for its notes as Desk\'s text grows', () => {
    expect(layout(LTX_TUNE, 1180, 1.5).height).toBeGreaterThan(layout(LTX_TUNE, 1180).height)
  })

  it('meets a box on the edge that faces the other end', () => {
    const b = { x: 0, y: 0, w: 100, h: 50 }
    expect(edgeToward(b, { x: 300, y: 25 })).toEqual({ x: 100, y: 25 })
    expect(edgeToward(b, { x: 50, y: 300 })).toEqual({ x: 50, y: 50 })
  })
})

describe('the words', () => {
  it('says what the model is, how many parts, and whose fine-tune', () => {
    expect(subtitle(LTX_TUNE)).toBe('A video model in 5 parts · a fine-tune of ltx-2.5-distilled · stable-diffusion.cpp')
    expect(subtitle(QWEN)).toBe('A chat model in one file · llama.cpp')
    expect(subtitle({ ...QWEN, kind: 'embedding' })).toBe('An embedding model in one file · llama.cpp')
  })

  it('counts parameters short, and says a part\'s origin and a file not here', () => {
    expect([count(22.0e9), count(350e6), count(4096)]).toEqual(['22.0B', '350M', '4,096'])
    expect([originWords({ from: 'fine-tune' }), originWords({ from: 'base' }), originWords({ from: null })]).toEqual(['from the fine-tune', 'from the base set', null])
    expect([onDiskWords({ onDisk: 'yes' }), onDiskWords({ onDisk: 'partly' }), onDiskWords({ onDisk: 'no' })]).toEqual([null, 'partly downloaded', 'not downloaded'])
  })

  it('names a tokenizer as a person knows it', () => {
    expect(tokenizerWords({ tokenizer: 'gpt2', vocabSize: 151936 })).toBe('BPE, 151,936 tokens')
    expect(tokenizerWords({ tokenizer: 'llama' })).toBe('SentencePiece')
    expect(tokenizerWords({})).toBeNull()
  })

  it('tells a screen reader what feeds each part and what it feeds', () => {
    expect(flowWords(LTX_TUNE, 'diffusion_model')).toBe('Takes from Text encoder (conditioning). Gives to Upscaler (latents), Audio VAE (audio latents).')
    expect(flowWords(LTX_TUNE, 'vae')).toBe('Takes from Upscaler (latents ×2). Gives to Frames.')
  })
})

describe('the small plate in a model\'s detail (#294)', () => {
  it('draws a set\'s parts and flows with each part\'s name, and none of the window\'s notes, leaders or words on the flows', () => {
    const html = renderToStaticMarkup(createElement(SmallPlate, { anatomy: LTX_TUNE, width: 360 }))
    for (const l of ['Text encoder', 'Diffusion model', 'Upscaler', 'Video VAE', 'Audio VAE']) expect(html).toContain(`<strong>${l}</strong>`)
    expect(html).toContain('class="studio-anatomy-flow"')
    expect(html).not.toContain('studio-anatomy-note')
    expect(html).not.toContain('studio-anatomy-leader')
    expect(html).not.toContain('studio-anatomy-flow-word')
    expect(html).not.toContain('Reads your prompt')
    // its ends' words wrap to the plate's edge
    expect(html).toMatch(/class="studio-anatomy-end"[^>]*style="[^"]*max-width:\d/)
    expect(html).not.toContain('zoom')
  })

  it('draws a single file\'s small stack with its name, and none of its facts or legend', () => {
    const html = renderToStaticMarkup(createElement(SmallPlate, { anatomy: QWEN, width: 360 }))
    expect(html).toContain('studio-anatomy-stack')
    expect(html).toContain(`<strong>${QWEN.parts[0]?.label}</strong>`)
    expect(html).not.toContain('studio-anatomy-fact')
    expect(html).not.toContain('studio-anatomy-legend')
    // its ends' words wrap to the plate's edge
    expect(html).toMatch(/class="studio-anatomy-end" data-kind="input"[^>]*style="[^"]*max-width:\d/)
    expect(html).toMatch(/class="studio-anatomy-end" data-kind="output"[^>]*style="[^"]*max-width:\d/)
  })

  it('keeps a deep model\'s small stack no taller than a panel shows at once, its leaves thinner', () => {
    for (const layers of [1, 12, 80, 126]) expect(study(SMALL_LEAST, layers, true).height, `${layers} layers`).toBeLessThanOrEqual(200)
  })

  it('puts a single file\'s name under its stack, inside the plate, and leaves the window\'s plate alone', () => {
    const html = renderToStaticMarkup(createElement(SmallPlate, { anatomy: QWEN, width: 360 }))
    const s = study(360, QWEN.parts[0]?.facts?.layers, true)
    expect(html).toContain(`top:${s.y + s.h + SMALL_NAME_BELOW}px`)
    expect(s.height).toBeGreaterThan(s.y + s.h + SMALL_NAME_BELOW + 10)
    expect(study(360, 12).height).toBe(study(360, 12).y + study(360, 12).h + 112)
  })

  it('lays out at its least on a narrower panel and shows it smaller', () => {
    const html = renderToStaticMarkup(createElement(SmallPlate, { anatomy: LTX_TUNE, width: 240 }))
    expect(html).toContain('zoom:0.75')
  })

  it('is one control that opens the window, named for its model, with its expand mark always drawn', () => {
    const html = renderToStaticMarkup(createElement(AnatomySmall, { id: 'set:ltx', name: 'LTX 2.5', onOpen: () => {} }))
    expect(html).toMatch(/^<div class="studio-anatomy studio-anatomy-small" role="button" tabindex="0" aria-label="Anatomy of LTX 2.5: open the full view" aria-busy="true" title="Open the full anatomy">/)
    expect(html).toContain('<svg class="studio-anatomy-expand"')
  })
})

describe('the view', () => {
  it('lists a set\'s parts in the order the data flows, each with its note, the fine-tune\'s own marked', () => {
    const html = renderToStaticMarkup(createElement(AnatomyView, { anatomy: LTX_TUNE, width: 1180 }))
    expect(html).toContain('<ol class="studio-anatomy-parts" aria-label="Parts, in the order the data flows">')
    const order = ['Text encoder', 'Diffusion model', 'Upscaler', 'Video VAE', 'Audio VAE'].map(l => html.indexOf(`<strong>${l}</strong>`))
    expect(order).toEqual([...order].sort((a, b) => a - b))
    expect(html).toContain('Reads your prompt into what the diffusion model follows')
    expect(html).toContain('ltx-2.5-22b-distilled-tune-Q8_0.gguf')
    expect(html).toContain('<span class="studio-anatomy-tune">from the fine-tune</span>')
    expect(html).toContain('Loaded · 38.4')
    // no mirror-written caption (#294): the sketch and its colours carry the nod
    expect(html).not.toContain('anatomia')
    expect(anatomySvg(LTX_TUNE)).not.toContain('anatomia')
    expect(html).toMatch(/<svg class="studio-anatomy-lines"[^>]*aria-hidden="true"/)
  })

  it('gives each plate\'s arrowheads and hatching ids of its own, so two windows\' plates never share one', () => {
    for (const a of [LTX_TUNE, QWEN]) {
      const html = renderToStaticMarkup(createElement(Fragment, null, createElement(AnatomyView, { anatomy: a, width: 1180 }), createElement(AnatomyView, { anatomy: a, width: 1180 })))
      const ids = [...html.matchAll(/<(?:marker|pattern) id="([^"]+)"/g)].map(m => m[1])
      expect(ids.length).toBeGreaterThanOrEqual(2)
      expect(new Set(ids).size).toBe(ids.length)
      for (const [, ref] of html.matchAll(/url\(#([^)]+)\)/g)) expect(ids).toContain(ref)
    }
  })

  it('draws a single file as its study: its facts, and its file beneath', () => {
    const html = renderToStaticMarkup(createElement(AnatomyView, { anatomy: QWEN, width: 1180 }))
    expect(html).toContain('<dt>Context</dt><dd class="desk-text-muted">32,768 tokens</dd>')
    expect(html).toContain('<dt>Layers</dt><dd class="desk-text-muted">36 deep · 2,560 wide</dd>')
    expect(html).toContain('<dt>Tokenizer</dt><dd class="desk-text-muted">BPE, 151,936 tokens</dd>')
    expect(html).toContain('Qwen/Qwen3-4B-GGUF / Qwen3-4B-Q4_K_M.gguf')
    expect(html).toContain('Not loaded')
  })
})

describe('the window', () => {
  it('opens one window a model, and brings it forward when asked again', () => {
    const windows: { id: string }[] = []
    const desk = {
      getState: () => ({ windows }) as never,
      openInstance: vi.fn(() => { const id = windows.length ? `anatomy#${windows.length + 1}` : 'anatomy'; windows.push({ id }); return id }),
      open: vi.fn(),
    }
    const first = openAnatomy(desk, 'video:ltx', 'LTX')
    const second = openAnatomy(desk, 'chat:qwen', 'Qwen')
    expect(openAnatomy(desk, 'video:ltx', 'LTX')).toBe(first)
    expect(desk.open).toHaveBeenCalledWith(first)
    expect([anatomyTitle(first), anatomyTitle(second), anatomyTitle('anatomy#9')]).toEqual(['Anatomy of LTX', 'Anatomy of Qwen', 'Anatomy'])
  })
})

describe('reading it again', () => {
  it('follows every kind of the model\'s set, so the set\'s vision entry loading reads it again', () => {
    const entry = (id: string, loaded: boolean) => ({ id, loaded, loading: false })
    const before = loadedKey([entry('chat:qwen3-vl-4b', false), entry('vision:qwen3-vl-4b', false), entry('chat:other', false)], 'chat:qwen3-vl-4b')
    expect(loadedKey([entry('chat:qwen3-vl-4b', false), entry('vision:qwen3-vl-4b', true), entry('chat:other', false)], 'chat:qwen3-vl-4b')).not.toBe(before)
    expect(loadedKey([entry('chat:qwen3-vl-4b', false), entry('vision:qwen3-vl-4b', false), entry('chat:other', true)], 'chat:qwen3-vl-4b')).toBe(before)
  })
})

describe('reading it', () => {
  afterEach(() => vi.unstubAllGlobals())
  const answer = (status: number, body: unknown) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status })))

  it('reads the document by the model\'s id', async () => {
    answer(200, QWEN)
    expect(await loadAnatomy('chat:q')).toEqual(QWEN)
    expect(vi.mocked(fetch).mock.calls[0]?.[0]).toBe('/api/models/anatomy?id=chat%3Aq')
  })

  it('is none from a backend older than it, and fails with the backend\'s words for a model it doesn\'t know', async () => {
    answer(404, {})
    expect(await loadAnatomy('chat:q')).toBeNull()
    answer(404, { error: 'No model chat:q' })
    await expect(loadAnatomy('chat:q')).rejects.toThrow('No model chat:q')
  })
})

describe('supporting files', () => {
  const withTokenizer = {
    ...QWEN,
    parts: [...QWEN.parts, { ...QWEN.parts[0]!, id: 'tokenizer', role: 'config', label: 'Tokenizer', file: 'tokenizer.json', of: 'model' }],
  }

  it('are listed in the note of the part they belong to, not drawn', () => {
    const set = { ...LTX_TUNE, parts: [...LTX_TUNE.parts, { ...LTX_TUNE.parts[0]!, id: 'tok', role: 'config', label: 'Tokenizer', file: 'text_encoders/tokenizer.json', of: 'llm' }] }
    expect(layout(set, 1180).parts.map(p => p.part.id)).not.toContain('tok')
    expect(renderToStaticMarkup(createElement(AnatomyView, { anatomy: set, width: 1180 }))).toContain('With tokenizer.json')
  })

  it('leave a single file drawn as itself', () => {
    expect(renderToStaticMarkup(createElement(AnatomyView, { anatomy: withTokenizer, width: 1180 }))).toContain('<strong>Language model</strong>')
  })

  it('are named in a single file\'s legend, in the window and in the SVG', () => {
    expect(renderToStaticMarkup(createElement(AnatomyView, { anatomy: withTokenizer, width: 1180 }))).toContain('With tokenizer.json')
    expect(anatomySvg(withTokenizer)).toContain('With tokenizer.json')
  })

  it('aren\'t counted among the set\'s parts in its subtitle', () => {
    const set = { ...LTX_TUNE, parts: [...LTX_TUNE.parts, { ...LTX_TUNE.parts[0]!, id: 'tok', role: 'config', label: 'Tokenizer', file: 'text_encoders/tokenizer.json', of: 'llm' }] }
    expect(subtitle(set)).toBe(subtitle(LTX_TUNE))
  })

  it('are drawn after all when the part they name isn\'t there', () => {
    const stray = { ...LTX_TUNE, parts: [...LTX_TUNE.parts, { ...LTX_TUNE.parts[0]!, id: 'tok', label: 'Tokenizer', of: 'nothing' }] }
    expect(layout(stray, 1180).parts.map(p => p.part.id)).toContain('tok')
  })
})
