import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FirstFrameNote, LOW_FPS, VideoWindow, clipSize, cropped, firstFrameProblem, fpsHelp, framesAllowed, longClip, recipe, sizeAllowed, videoPace, videoPhase, videoRequest } from './Video'
import { VIDEO_OFF } from './modelActions'
import { sizeFor } from './pictures'

const { studio, hooks, finished, stream, mode } = vi.hoisted(() => ({
  studio: { current: {} as Record<string, unknown> },
  // Where the window's work runs, as its useServerMode says: here, until a test says otherwise.
  mode: { current: null as null | Record<string, unknown> },
  // What a window says it has finished, and the events its next request is answered with.
  finished: { calls: [] as string[] },
  stream: { events: [] as { event: string; data: unknown }[] },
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
// No desktop app's server choice here: the window's placement is read as it opens.
vi.mock('./ServerChoice', () => ({ useServerChoice: () => null }))
vi.mock('./sse', () => ({ postStream: async (_url: string, _body: unknown, onEvent: (e: unknown) => void) => stream.events.forEach(onEvent) }))
const HERE = { unsupported: false, off: false, server: null, shared: false, held: null, on: null }
vi.mock('./parts', async original => ({ ...await original<object>(), ModelPicker: () => null, StubNotice: () => null, useServerMode: () => mode.current ?? HERE }))

const form = {
  prompt: ' a fornax at dusk ', image: null, width: 672, height: 448, frames: 49, fps: 24, steps: 8, cfg: 1, seed: '', twoStage: true, audio: true,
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

  it('says how many clips one waits behind on a server, or that it waits, where the server doesn\'t say (fornax4j#1206)', () => {
    // the server's place in line is from 1, the next, and counts only the waiting ones (fornax4j's VideoJobs): the clip
    // being made is ahead of them too, so place 2 has two clips ahead of it
    expect(videoPhase(null, 'queued', 1)).toBe('Next in line on the server…')
    expect(videoPhase(null, 'queued', 2)).toBe('Waiting behind 2 other clips on the server…')
    expect(videoPhase(null, 'queued', 4)).toBe('Waiting behind 4 other clips on the server…')
    expect(videoPhase(null, 'queued', 0)).toBe('Waiting for its turn on the server…')
    expect(videoPhase(null, 'queued', null)).toBe('Waiting for its turn on the server…')
    expect(videoPhase(null, 'queued')).toBe('Waiting for its turn on the server…')
  })

  it('says the pace and the time left where each is known: a server times no step before its second (fornax4j#1206)', () => {
    const p = { step: 2, steps: 8, stage: 1, stages: 2 }
    expect(videoPace({ ...p, secondsPerStep: 1.5 })).toBe('1.50 s a step')
    expect(videoPace({ ...p, secondsPerStep: 1.5, remainingSeconds: 12 })).toBe('1.50 s a step, about 12.0 s to go')
    expect(videoPace({ ...p, secondsPerStep: null, remainingSeconds: 12 })).toBe('About 12.0 s to go')
    expect(videoPace({ ...p, secondsPerStep: null, remainingSeconds: null })).toBe('')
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

describe('a clip’s size from its first frame', () => {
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
    expect(firstFrameProblem(1024, 1024)).toBeNull()
    expect(firstFrameProblem(64, 64)).toBeNull()
    expect(firstFrameProblem(240, 100)).toBeNull()
    expect(firstFrameProblem(63, 200)).toContain('at least 64')
    expect(firstFrameProblem(500, 60)).toContain('at least 64')
    expect(firstFrameProblem(241, 100)).toContain('too long')
    expect(firstFrameProblem(100, 241)).toContain('too long')
  })
})

describe('what the window says of a first frame', () => {
  const note = (picture: [number, number], width: number, height: number, extra: object = {}) =>
    renderToStaticMarkup(createElement(FirstFrameNote, {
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
  const draw = (defaults: object) => {
    studio.current = { chosen: () => ({ id: 'video:x', name: 'X', defaults, sizeBytes: 1, loaded: false }), refresh: () => {} }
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

  describe('on a server (fornax4j#1206)', () => {
    const server = 'http://127.0.0.1:54154'
    afterEach(() => { mode.current = null })
    const generate = (html: string) => html.match(/<button[^>]*>Generate<\/button>/)?.[0] ?? ''
    const twoStage = (html: string) => html.match(/<input[^>]*type="checkbox"[^>]*>(?=(?:(?!<input).)*Two-stage)/s)?.[0] ?? ''

    it('runs there, Two-stage held to the set\'s own recipe, and says so', () => {
      mode.current = { ...HERE, server, shared: true, on: server }
      const html = draw({ twoStage: true })
      expect(html).toContain('The server uses the set’s own recipe.')
      expect(twoStage(html)).toMatch(/disabled/)
      expect(twoStage(html)).toMatch(/checked/)
      expect(generate(html)).not.toMatch(/disabled/)
      expect(html).not.toContain('role="note"')
      // a one-pass set stays one pass, its steps shown
      expect(draw({ twoStage: false })).toContain('Steps')
    })

    it('says video is off, and why, with Generate unavailable, on a server with no ffmpeg', () => {
      mode.current = { ...HERE, server, shared: true, off: true, held: VIDEO_OFF, on: null }
      const html = draw({ twoStage: true })
      expect(html).toContain(`<strong>Video is off.</strong> ${VIDEO_OFF}`)
      expect(generate(html)).toMatch(/disabled/)
    })

    it('changes nothing on Studio\'s own server: Two-stage is the person\'s, with no note', () => {
      const html = draw({ twoStage: true })
      expect(html).not.toContain('The server uses')
      expect(html).not.toContain('Video is off.')
      expect(twoStage(html)).toMatch(/checked/)
      expect(generate(html)).toContain('Generate')
      expect(twoStage(html)).not.toMatch(/disabled/)
      expect(generate(html)).not.toMatch(/disabled/)
    })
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
  const isNote = (n: Node) => n.type === FirstFrameNote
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
  it('takes Two-stage from the set\'s recipe on a server, though it was unticked here (fornax4j#1206)', () => {
    const box = () => (all(tree).find(field('Two-stage'))!.props as { checked?: boolean }).checked
    act(field('Two-stage'), 'onChange', false)
    expect(box()).toBe(false)
    mode.current = { ...HERE, server: 'http://127.0.0.1:54154', on: 'http://127.0.0.1:54154' }
    try {
      render()
      expect(box()).toBe(true)
    } finally {
      mode.current = null
    }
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
  it('isn’t taken from a picture that can’t be used', async () => {
    await choose(500, 60)
    expect(size()).toEqual([672, 448])
    expect((all(tree).find(n => n.props.children as unknown === 'Generate')!.props as { disabled?: boolean }).disabled).toBe(true)
  })
})
