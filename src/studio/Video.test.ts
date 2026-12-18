import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { KeyframeNote, LOW_FPS, VideoWindow, clipSize, cropped, fpsHelp, framesAllowed, keyframeProblem, longClip, recipe, sizeAllowed, takesEndFrame, videoPhase, videoRequest } from './Video'
import { sizeFor } from './pictures'

const { studio, hooks, finished, stream } = vi.hoisted(() => ({
  studio: { current: {} as Record<string, unknown> },
  // What a window says it has finished, and the events its next request is answered with.
  finished: { calls: [] as string[] },
  stream: { events: [] as { event: string; data: unknown }[], sent: [] as unknown[] },
  // React's hooks as the window's own, when it is driven: there is no DOM here for React to do it.
  hooks: { current: null as null | Record<'useState' | 'useRef' | 'useEffect' | 'useCallback', (...args: never[]) => unknown> },
}))
vi.mock('react', async original => {
  const react = await original<Record<string, (...args: never[]) => unknown>>()
  const own = (name: 'useState' | 'useRef' | 'useEffect' | 'useCallback') => (...args: never[]) => (hooks.current ?? react)[name]!(...args)
  return { ...react, useState: own('useState'), useRef: own('useRef'), useEffect: own('useEffect'), useCallback: own('useCallback') }
})
vi.mock('@liberation-data/desk/react', async original => {
  const desk = await original<{ useWindowProgress: (p: never) => void }>()
  return { ...desk, useWindowProgress: (p: never) => { if (!hooks.current) desk.useWindowProgress(p) } }
})
vi.mock('./state', () => ({ useStudio: () => studio.current, useFinished: () => (result: string) => finished.calls.push(result) }))
vi.mock('./sse', () => ({
  postStream: async (_url: string, body: unknown, onEvent: (e: unknown) => void) => { stream.sent.push(body); stream.events.forEach(onEvent) },
}))
vi.mock('./parts', async original => ({ ...await original<object>(), ModelPicker: () => null, StubNotice: () => null }))

const form = {
  prompt: ' a fornax at dusk ', image: null, endImage: null, loop: false, width: 672, height: 448, frames: 49, fps: 24, steps: 8, cfg: 1, seed: '', twoStage: true, audio: true,
}

describe('videoRequest', () => {
  it('leaves the steps to the two-stage recipe, and sends no image when there is none', () => {
    expect(videoRequest('video:ltx-2.5-distilled', form)).toEqual({
      model: 'video:ltx-2.5-distilled', prompt: 'a fornax at dusk', width: 672, height: 448, frames: 49, fps: 24, cfg: 1, seed: -1,
      twoStage: true, audio: true,
    })
  })

  it('sends the steps for one pass, the first frame, and sound off', () => {
    const r = videoRequest('video:ltx-2.5-dev', { ...form, twoStage: false, audio: false, steps: 20, seed: '7', image: 'data:image/png;base64,AAAA' })
    expect(r).toMatchObject({ twoStage: false, audio: false, steps: 20, seed: 7, image: 'data:image/png;base64,AAAA' })
    expect(r).not.toHaveProperty('endImage')
  })

  const first = 'data:image/png;base64,FIRST', last = 'data:image/jpeg;base64,LAST'
  it('sends an end frame alone, with no first frame', () => {
    const r = videoRequest('video:ltx-2.5-distilled', { ...form, endImage: last })
    expect(r).toMatchObject({ endImage: last })
    expect(r).not.toHaveProperty('image')
  })
  it('sends both frames', () => {
    expect(videoRequest('video:ltx-2.5-distilled', { ...form, image: first, endImage: last })).toMatchObject({ image: first, endImage: last })
  })
  it('sends the first frame as the end frame for a loop, over an end frame of its own', () => {
    expect(videoRequest('video:ltx-2.5-distilled', { ...form, image: first, loop: true })).toMatchObject({ image: first, endImage: first })
    expect(videoRequest('video:ltx-2.5-distilled', { ...form, image: first, endImage: last, loop: true })).toMatchObject({ image: first, endImage: first })
  })
  it('sends no end frame for a loop without a first frame', () => {
    const r = videoRequest('video:ltx-2.5-distilled', { ...form, loop: true })
    expect(r).not.toHaveProperty('endImage')
    expect(r).not.toHaveProperty('image')
    expect(videoRequest('video:ltx-2.5-distilled', { ...form, endImage: last, loop: true })).not.toHaveProperty('endImage')
  })
})

describe('which models take an end frame', () => {
  it('is the LTX-2.5 presets, and fine-tunes of them, by their LTX-2.5 parts', () => {
    expect(takesEndFrame({ id: 'video:ltx-2.5-distilled' })).toBe(true)
    expect(takesEndFrame({ id: 'video:ltx-2.5-dev', parts: [] })).toBe(true)
    expect(takesEndFrame({ id: 'video:someone-ltx-lora', parts: [{ repo: 'someone/lora' }, { repo: 'Lightricks/LTX-2.5' }] })).toBe(true)
  })
  it('is no other model, and none while none is chosen', () => {
    expect(takesEndFrame({ id: 'video:wan-2.2', parts: [{ repo: 'Wan-AI/Wan2.2' }] })).toBe(false)
    expect(takesEndFrame({ id: 'video:x' })).toBe(false)
    expect(takesEndFrame(null)).toBe(false)
    expect(takesEndFrame(undefined)).toBe(false)
  })
})

describe('video form', () => {
  it('takes 8n + 1 frames', () => {
    expect([9, 49, 121, 257, 313].every(framesAllowed)).toBe(true)
    expect([8, 48, 50, 314, 1, 321, 1001].some(framesAllowed)).toBe(false)
  })

  it('flags long clips at full size', () => {
    expect(longClip({ frames: 313, width: 672, height: 448, twoStage: true })).toBe(true)
    expect(longClip({ frames: 49, width: 672, height: 448, twoStage: true })).toBe(false)
    expect(longClip({ frames: 313, width: 336, height: 224, twoStage: true })).toBe(false)
    expect(longClip({ frames: 241, width: 672, height: 448, twoStage: true })).toBe(false)
    expect(longClip({ frames: 257, width: 672, height: 448, twoStage: true })).toBe(true)
    expect(longClip({ frames: 257, width: 1344, height: 896, twoStage: false })).toBe(true)
  })

  it('doubles the size for two-stage', () => {
    expect(clipSize({ width: 672, height: 448, twoStage: true })).toEqual({ width: 1344, height: 896 })
    expect(clipSize({ width: 672, height: 448, twoStage: false })).toEqual({ width: 672, height: 448 })
  })

  it('says which stage a render is in', () => {
    expect(videoPhase(null, 'generating')).toBe('Reading the prompt…')
    expect(videoPhase({ step: 3, steps: 8, secondsPerStep: 1, stage: 1, stages: 2 }, 'generating')).toBe('Draft: step 3 of 8')
    expect(videoPhase({ step: 1, steps: 3, secondsPerStep: 1, stage: 2, stages: 2 }, 'generating')).toBe('Refine at twice the size: step 1 of 3')
    expect(videoPhase({ step: 5, steps: 20, secondsPerStep: 1, stage: 1, stages: 1 }, 'generating')).toBe('Step 5 of 20')
    expect(videoPhase({ step: 3, steps: 3, secondsPerStep: 1, stage: 2, stages: 2 }, 'encoding')).toBe('Making the .mp4…')
  })
})

describe('a model’s recipe', () => {
  it('is what its preset says, and everything for a backend that says nothing', () => {
    expect(recipe({ twoStage: true, cfgFixed: true })).toEqual({ canTwoStage: true, cfgFixed: true })
    expect(recipe({ twoStage: false, cfgFixed: false })).toEqual({ canTwoStage: false, cfgFixed: false })
    expect(recipe({ cfg: 3 })).toEqual({ canTwoStage: true, cfgFixed: false })
    expect(recipe(undefined)).toEqual({ canTwoStage: true, cfgFixed: false })
  })

  it('keeps a request from asking for what the backend refuses', () => {
    const dev = videoRequest('video:ltx-2.5-dev', { ...form, steps: 20, cfg: 3 }, { twoStage: false, cfgFixed: false })
    expect(dev).toMatchObject({ twoStage: false, steps: 20, cfg: 3 })
    const distilled = videoRequest('video:ltx-2.5-distilled', { ...form, cfg: 3 }, { twoStage: true, cfgFixed: true })
    expect(distilled).toMatchObject({ twoStage: true, cfg: 1 })
    expect(distilled).not.toHaveProperty('steps')
  })
})

describe('a clip’s size from its first or end frame', () => {
  const area = 672 * 448
  it('has the picture’s shape, in multiples of 32', () => {
    expect(sizeFor(1024, 1024, area)).toEqual({ width: 544, height: 544 })
    expect(sizeFor(1344, 896, area)).toEqual({ width: 672, height: 448 })
    for (const [w, h] of [[1920, 1080], [1080, 1920], [1600, 1200], [3024, 4032], [1000, 700], [240, 100], [100, 240], [64, 64]] as const) {
      const c = sizeFor(w, h, area)
      expect(c.width % 32).toBe(0)
      expect(c.height % 32).toBe(0)
      expect(cropped({ width: w, height: h }, c)).toBeLessThan(0.06)
      expect(c.width * c.height).toBeGreaterThan(area * 0.8)
      expect(c.width * c.height).toBeLessThan(area * 1.25)
    }
  })

  it('stays within what the backend takes', () => {
    for (const area of [128 * 128, 1536 * 1536]) for (const [w, h] of [[2400, 1000], [1000, 2400], [1, 1]] as const) {
      const c = sizeFor(w, h, area)
      for (const side of [c.width, c.height]) expect(side >= 128 && side <= 1536).toBe(true)
    }
  })

  it('says how much is cut off', () => {
    expect(cropped({ width: 1024, height: 1024 }, { width: 672, height: 448 })).toBeCloseTo(1 / 3)
    expect(cropped({ width: 448, height: 672 }, { width: 672, height: 448 })).toBeCloseTo(1 - 4 / 9)
    expect(cropped({ width: 1344, height: 896 }, { width: 672, height: 448 })).toBeCloseTo(0)
  })

  it('refuses what the backend would, saying why', () => {
    expect(keyframeProblem(1024, 1024)).toBeNull()
    expect(keyframeProblem(64, 64)).toBeNull()
    expect(keyframeProblem(240, 100)).toBeNull()
    expect(keyframeProblem(63, 200)).toContain('at least 64')
    expect(keyframeProblem(500, 60)).toContain('at least 64')
    expect(keyframeProblem(241, 100)).toContain('too long')
    expect(keyframeProblem(100, 241)).toContain('too long')
  })
})

describe('what the window says of a first or end frame', () => {
  const note = (picture: [number, number], width: number, height: number, extra: object = {}) =>
    renderToStaticMarkup(createElement(KeyframeNote, {
      picture: { width: picture[0], height: picture[1] }, width, height, twoStage: false, sized: false, busy: false, onFit: () => {}, onUndo: () => {}, ...extra,
    }))
  it('is why it can’t be used, and nothing else', () => {
    const html = note([500, 60], 672, 448, { sized: true })
    expect(html).toContain('at least 64')
    expect(html).not.toMatch(/Undo|Use its shape|cut off|soft/)
  })
  it('is how much is cut off, with the way out, and nothing when it fits', () => {
    expect(note([1024, 1024], 672, 448)).toMatch(/33% of the picture is cut off to fit 672×448.*Use its shape/)
    expect(note([1344, 896], 672, 448)).not.toMatch(/cut off|Use its shape|soft|Undo/)
    expect(note([1024, 1024], 144, 160)).not.toContain('cut off')   // the engine makes 160×160 of it
    expect(note([1024, 1024], 144, 128)).toContain('20% of the picture')   // and 160×128 of this
  })
  it('says nothing of a size half typed, and still offers the picture’s', () => {
    for (const width of [0, 6, 67]) {
      const html = note([64, 64], width, 448)
      expect(html).not.toMatch(/cut off|soft/)
      expect(html).toContain('Use its shape')
    }
  })
  it('offers to undo the picture’s size only when it was taken, and not while rendering', () => {
    expect(note([1024, 1024], 544, 544, { sized: true })).toMatch(/Sized to your picture.*Undo/)
    expect(note([1024, 1024], 544, 544, { sized: true, busy: true })).toMatch(/<button[^>]* disabled[^>]*>.*Undo/)
    expect(note([1024, 1024], 544, 544)).not.toContain('Undo')
  })
  it('is that it is small, against the size two-stage refines to', () => {
    expect(note([400, 400], 544, 544)).not.toContain('soft')
    expect(note([400, 400], 544, 544, { twoStage: true })).toContain('soft')
  })
})

it('marks low frame rates', () => {
  expect(fpsHelp(LOW_FPS - 1)).toContain('Use 24')
  expect(fpsHelp(LOW_FPS)).toBeUndefined()
})

it('takes the sizes the backend takes', () => {
  for (const [w, h] of [[128, 1536], [688, 448]] as const) expect(sizeAllowed(w, h)).toBe(true)
  for (const [w, h] of [[0, 448], [112, 448], [448, 1552], [680, 448]] as const) expect(sizeAllowed(w, h)).toBe(false)
})

describe('the Video window', () => {
  beforeEach(() => vi.stubGlobal('window', {}))
  afterEach(() => vi.unstubAllGlobals())
  const draw = (defaults: object, id = 'video:x') => {
    studio.current = { chosen: () => ({ id, name: 'X', defaults, sizeBytes: 1, loaded: false }), refresh: () => {} }
    return renderToStaticMarkup(createElement(VideoWindow))
  }
  it('has no guidance for a model whose own is fixed', () => {
    const html = draw({ twoStage: true, cfgFixed: true })
    expect(html).not.toMatch(/Guidance|Steps|Not for this model/)
    expect(html).toContain('the clip is 1344×896')
  })
  it('has one pass only, with its steps and guidance, for a model with no two-stage', () => {
    const html = draw({ twoStage: false, cfgFixed: false })
    for (const shown of ['Guidance', 'Steps', 'Not for this model']) expect(html).toContain(shown)
  })
  it('has an end frame and Loop for a model that takes an end frame, Loop off until there is a first frame', () => {
    const html = draw({}, 'video:ltx-2.5-distilled')
    expect(html).toContain('End frame')
    expect(html).toContain('Optional: a PNG or JPEG the clip ends on.')
    expect(html).toContain('Loop')
    expect(html).toContain('The clip ends on its first frame. Choose a first frame to use it.')
  })
  it('has neither for a model that takes no end frame', () => {
    expect(draw({})).not.toMatch(/End frame|Loop/)
  })
})

describe('the size, as pictures are chosen, sizes typed and models changed, and the clip once made', () => {
  type Node = { type: unknown; props: Record<string, never> & { children?: unknown } }
  let cells: unknown[]
  let tree: unknown
  let pictures: (() => void)[]
  const render = () => {
    const effects: (() => void)[] = []
    let at = 0
    const cell = <T,>(first: () => T) => {
      const i = at++
      if (!(i in cells)) cells[i] = first()
      return i
    }
    hooks.current = {
      useState: (first: unknown) => {
        const i = cell(() => first)
        return [cells[i], (next: unknown) => { cells[i] = typeof next === 'function' ? next(cells[i]) : next }]
      },
      useRef: (first: unknown) => cells[cell(() => ({ current: first }))],
      useCallback: (f: unknown) => f,
      useEffect: (f: () => unknown, deps: unknown[]) => {
        const i = cell(() => null)
        const before = cells[i] as unknown[] | null
        if (before && deps.every((d, n) => d === before[n])) return
        cells[i] = deps
        effects.push(() => void f())
      },
    } as never
    tree = VideoWindow()
    effects.forEach(f => f())
    hooks.current = null
    if (effects.length) render()
  }
  const all = (node: unknown): Node[] => Array.isArray(node) ? node.flatMap(all)
    : node && typeof node === 'object' && 'props' in node
      ? [node as Node, ...Object.values((node as Node).props).flatMap(p => p && typeof p === 'object' ? all(p) : [])] : []
  const act = (find: (n: Node) => boolean, handler: string, arg?: unknown) => {
    const node = all(tree).find(find) as { props: Record<string, (arg: unknown) => void> } | undefined
    expect(node).toBeDefined()
    node!.props[handler]!(arg)
    render()
  }
  const field = (label: string) => (n: Node) => (n.props as { label?: string }).label === label
  const size = () => ['Width', 'Height'].map(l => (all(tree).find(field(l))!.props as { value?: number }).value)
  const type = (width: number) => act(field('Width'), 'onChange', { target: { value: String(width) } })
  const isNote = (n: Node) => n.type === KeyframeNote
  const fit = () => act(isNote, 'onFit')
  const undo = () => act(isNote, 'onUndo')
  const sized = () => (all(tree).find(isNote)!.props as { sized?: boolean }).sized
  const remove = () => act(n => n.props.children as unknown === 'Remove', 'onClick')
  /** Once the page has had its turn: a picture's reads resolve in promises. */
  const settle = async () => { await new Promise(r => setTimeout(r, 0)); render() }
  /** Chosen, but still being decoded: pictures.shift() decodes it. */
  const pick = async (width: number, height: number) => {
    act(n => n.type === 'input', 'onChange', { target: { files: [{ name: `${width}x${height}.png` }], value: '' } })
    await settle()
  }
  const read = async () => { pictures.shift()!(); await settle() }
  const choose = async (width: number, height: number) => { await pick(width, height); await read() }
  const model = (id: string, width = 672, height = 448) => {
    const m = { id, name: id, defaults: { width, height }, sizeBytes: 1, loaded: false }
    studio.current = { chosen: () => m, refresh: () => {} }
    render()
  }

  beforeEach(() => {
    cells = []
    pictures = []
    finished.calls = []
    stream.sent = []
    vi.stubGlobal('window', {})
    vi.stubGlobal('FileReader', class {
      result = ''
      onload = () => {}
      readAsDataURL(file: { name: string }) { this.result = file.name; this.onload() }
    })
    vi.stubGlobal('Image', class {
      naturalWidth = 0
      naturalHeight = 0
      onload = () => {}
      set src(url: string) {
        [this.naturalWidth, this.naturalHeight] = url.match(/\d+/g)!.map(Number) as [number, number]
        pictures.push(() => this.onload())
      }
    })
    model('a')
  })
  afterEach(() => vi.unstubAllGlobals())

  it('is the picture’s, and undone to the one before, which the next picture leaves', async () => {
    await choose(1024, 1024)
    expect(size()).toEqual([544, 544])
    undo()
    expect(size()).toEqual([672, 448])
    expect(sized()).toBe(false)
    await choose(448, 672)
    expect(size()).toEqual([672, 448])
  })
  it('is undone to the one before the first of several pictures', async () => {
    await choose(1024, 1024)
    await choose(448, 672)
    undo()
    expect(size()).toEqual([672, 448])
  })
  it('is undone to the one before the first, when that was removed', async () => {
    type(640)
    await choose(1024, 1024)
    fit()
    remove()
    await choose(448, 672)
    expect(size()).toEqual([448, 672])
    undo()
    expect(size()).toEqual([640, 448])
  })
  it('is left as typed, even while a picture is being read, until its shape is asked for', async () => {
    await pick(1024, 1024)
    type(640)
    await read()
    expect(size()).toEqual([640, 448])
    fit()
    expect(size()).toEqual([544, 544])
    undo()
    expect(size()).toEqual([640, 448])
    fit()
    type(704)
    expect(sized()).toBe(false)
    model('b', 512, 320)
    expect(size()).toEqual([704, 544])
    remove()
    model('c')
    expect(size()).toEqual([704, 544])
  })
  it('is the last picture’s, whichever is read first, and no removed one’s', async () => {
    await choose(1024, 1024)
    await pick(1344, 896)
    await pick(448, 672)
    pictures.pop()!()
    await settle()
    await read()
    expect(size()).toEqual([448, 672])
    await pick(1024, 1024)
    remove()
    await read()
    expect(size()).toEqual([448, 672])
  })
  it('is a picture’s through a change of model, and the model’s once there is none', async () => {
    await choose(1024, 1024)
    model('b', 512, 320)
    expect(size()).toEqual([544, 544])
    remove()
    model('c', 704, 448)
    expect(size()).toEqual([704, 448])
    await choose(1024, 1024)
    undo()
    expect(size()).toEqual([704, 448])
  })
  it('tells the dock of a clip once made, by its URL', async () => {
    vi.stubGlobal('window', { setInterval: () => 0, clearInterval: () => {} })   // the clock while it renders
    stream.events = [{ event: 'done', data: { url: '/out/a.mp4', seconds: 1 } }]
    act(n => n.props.children as unknown === 'Generate', 'onClick')
    await new Promise(r => setTimeout(r, 0))
    expect(finished.calls).toEqual(['/out/a.mp4'])
  })
  it('isn’t taken from a picture the backend would refuse as too large, saying so before sending', async () => {
    await choose(9000, 9000)
    expect(size()).toEqual([672, 448])
    expect(all(tree).some(n => n.props.className as unknown === 'studio-failure' && n.props.children as unknown === '9000x9000.png is too large: at most 64 megapixels.')).toBe(true)
  })
  /** The end frame's picker: the second file input, and its Choose or Change button. */
  const pickEnd = async (width: number, height: number) => {
    const input = all(tree).filter(n => n.type === 'input')[1] as unknown as { props: { onChange: (e: unknown) => void } }
    input.props.onChange({ target: { files: [{ name: `${width}x${height}.png` }], value: '' } })
    render()
    await settle()
  }
  const chooseEnd = async (width: number, height: number) => { await pickEnd(width, height); await read() }
  const endButton = () => all(tree).filter(n => ['Choose…', 'Change…'].includes(n.props.children as unknown as string))[1]!.props as { disabled?: boolean }
  const loopBox = () => all(tree).find(field('Loop'))?.props as { checked: boolean; disabled: boolean; description: string } | undefined
  const generate = async () => {
    vi.stubGlobal('window', { setInterval: () => 0, clearInterval: () => {} })   // the clock while it renders
    stream.events = []
    act(n => n.props.children as unknown === 'Generate', 'onClick')
    await new Promise(r => setTimeout(r, 0))
    return stream.sent.at(-1) as Record<string, unknown>
  }
  const generateOff = () => (all(tree).find(n => n.props.children as unknown === 'Generate')!.props as { disabled?: boolean }).disabled
  it('is the end frame’s when there is no first frame, which it is sent without', async () => {
    model('video:ltx-2.5-distilled')
    await chooseEnd(1024, 1024)
    expect(size()).toEqual([544, 544])
    expect(loopBox()).toMatchObject({ disabled: true, checked: false, description: 'The clip ends on its first frame. Choose a first frame to use it.' })
    const sent = await generate()
    expect(sent.endImage).toBe('1024x1024.png')
    expect(sent).not.toHaveProperty('image')
  })
  it('is the first frame’s, whichever is chosen first, with both sent', async () => {
    model('video:ltx-2.5-distilled')
    await choose(1344, 896)
    await chooseEnd(1024, 1024)
    expect(size()).toEqual([672, 448])
    await chooseEnd(448, 672)
    await choose(1024, 1024)
    expect(size()).toEqual([544, 544])
    expect(await generate()).toMatchObject({ image: '1024x1024.png', endImage: '448x672.png' })
  })
  it('loops on the first frame, the end frame’s picker following it, until the first frame is removed', async () => {
    model('video:ltx-2.5-distilled')
    await choose(1344, 896)
    await chooseEnd(1024, 1024)
    expect(loopBox()).toMatchObject({ disabled: false, checked: false })
    act(field('Loop'), 'onChange', true)
    expect(loopBox()!.checked).toBe(true)
    expect(endButton().disabled).toBe(true)
    expect(all(tree).some(n => n.props.children as unknown === 'Follows the first frame, while Loop is on.')).toBe(true)
    expect(all(tree).filter(n => n.props.children as unknown === 'Remove')).toHaveLength(1)
    expect(await generate()).toMatchObject({ image: '1344x896.png', endImage: '1344x896.png' })
    remove()
    expect(loopBox()).toMatchObject({ disabled: true, checked: false })
    expect(endButton().disabled).toBeFalsy()
    const sent = await generate()
    expect(sent).not.toHaveProperty('image')
    expect(sent.endImage).toBe('1024x1024.png')   // its own again
    await choose(1344, 896)
    expect(loopBox()).toMatchObject({ disabled: false, checked: false })   // off with the first frame, not back on with the next
    expect(endButton().disabled).toBeFalsy()
  })
  it('is the first frame’s, while it is still being read, over an end frame read before it', async () => {
    model('video:ltx-2.5-distilled')
    await pick(1024, 1024)
    await pickEnd(448, 672)
    pictures.pop()!()   // the end frame, read first
    await settle()
    expect(size()).toEqual([672, 448])
    await read()
    expect(size()).toEqual([544, 544])
  })
  it('is the end frame’s once a first frame still being read is removed, or can’t be read', async () => {
    model('video:ltx-2.5-distilled')
    await choose(1344, 896)
    await pick(1024, 1024)
    remove()
    await pickEnd(448, 672)
    pictures.pop()!()
    await settle()
    expect(size()).toEqual([448, 672])
    await read()   // the removed one, dropped
    expect(size()).toEqual([448, 672])
    cells = []
    model('video:ltx-2.5-distilled')
    await choose(9000, 9000)
    await chooseEnd(1024, 1024)
    expect(size()).toEqual([544, 544])
  })
  it('is the model’s for one that takes no end frame, which the end frame keeps for the model that does', async () => {
    model('video:ltx-2.5-distilled')
    await chooseEnd(1024, 1024)
    model('video:x', 512, 320)
    expect(size()).toEqual([512, 320])
    model('video:ltx-2.5-distilled')
    expect(all(tree).some(n => (n.props as { alt?: string }).alt === 'End frame: 1024x1024.png')).toBe(true)
    expect(await generate()).toMatchObject({ endImage: '1024x1024.png' })
  })
  it('sends no end frame for a model that takes none', async () => {
    model('video:ltx-2.5-distilled')
    await chooseEnd(1024, 1024)
    model('video:x')
    expect(loopBox()).toBeUndefined()
    expect(await generate()).not.toHaveProperty('endImage')
  })
  it('isn’t taken from an end frame that can’t be used, which keeps the clip from being made', async () => {
    model('video:ltx-2.5-distilled')
    await chooseEnd(500, 60)
    expect(size()).toEqual([672, 448])
    expect(generateOff()).toBe(true)
    expect(all(tree).filter(isNote)).toHaveLength(1)
  })
  it('is removed with its Remove, and one still being read is dropped, neither sent', async () => {
    model('video:ltx-2.5-distilled')
    await chooseEnd(1024, 1024)
    remove()
    expect(await generate()).not.toHaveProperty('endImage')
    await chooseEnd(1024, 1024)
    await pickEnd(448, 672)   // a change, still being read
    remove()
    await read()
    expect(all(tree).some(n => (n.props as { alt?: string }).alt?.startsWith('End frame'))).toBe(false)
    expect(await generate()).not.toHaveProperty('endImage')
  })
  it('isn’t taken from an end frame the backend would refuse as too large, saying so before sending', async () => {
    model('video:ltx-2.5-distilled')
    await chooseEnd(9000, 9000)
    expect(size()).toEqual([672, 448])
    expect(all(tree).some(n => n.props.className as unknown === 'studio-failure' && n.props.children as unknown === '9000x9000.png is too large: at most 64 megapixels.')).toBe(true)
    expect(await generate()).not.toHaveProperty('endImage')
  })
  it('offers the Undo of the size to an end frame that gave it alone, and not to one beside a first frame', async () => {
    model('video:ltx-2.5-distilled')
    await chooseEnd(1024, 1024)
    expect(sized()).toBe(true)
    await choose(1024, 1024)
    await chooseEnd(448, 672)
    expect(all(tree).filter(isNote).map(n => (n.props as { sized?: boolean }).sized)).toEqual([true, false])
  })
  it('isn’t taken from a picture that can’t be used', async () => {
    await choose(500, 60)
    expect(size()).toEqual([672, 448])
    expect((all(tree).find(n => n.props.children as unknown === 'Generate')!.props as { disabled?: boolean }).disabled).toBe(true)
  })
})
