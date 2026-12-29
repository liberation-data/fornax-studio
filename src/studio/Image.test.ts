import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ImageWindow, stoppedImage } from './Image'
import { UpsampleField } from './Upsample'

const { studio, hooks, streams, place } = vi.hoisted(() => ({
  // where the window is: the server images are made on, and whether a host holds the page
  place: { server: null as string | null, hosted: false },
  studio: { current: {} as Record<string, unknown> },
  // the image requests sent, each with what hears its events, ended by its own end()
  streams: [] as { url: string; body: Record<string, unknown>; send: (event: string, data: unknown) => void; end: () => void }[],
  // React's hooks as the window's own, when it is driven: there is no DOM here for React to do it (as Video.test's).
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
vi.mock('./state', () => ({ useStudio: () => studio.current, useFinished: () => () => {} }))
vi.mock('./parts', async original => ({ ...await original<object>(), ModelPicker: () => null, StubNotice: () => null,
  useServerMode: () => ({ unsupported: false, off: false, server: place.server, shared: false, held: null, on: place.server }) }))
vi.mock('./hosted', async original => ({ ...await original<object>(), isHosted: () => place.hosted }))
vi.mock('./sse', async original => ({
  ...await original<object>(),
  postStream: (url: string, body: Record<string, unknown>, onEvent: (e: { event: string; data: unknown }) => void) =>
    new Promise<void>(end => streams.push({ url, body, send: (event, data) => onEvent({ event, data }), end })),
}))

describe('the image’s size and Generate, as reference images are dropped, removed, sizes typed and models changed', () => {
  type Node = { type: unknown; props: Record<string, never> & { children?: unknown } }
  let cells: unknown[]
  let tree: unknown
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
    tree = ImageWindow()
    effects.forEach(f => f())
    hooks.current = null
    if (effects.length) render()
  }
  const all = (node: unknown): Node[] => Array.isArray(node) ? node.flatMap(all)
    : node && typeof node === 'object' && 'props' in node
      ? [node as Node, ...Object.values((node as Node).props).flatMap(p => p && typeof p === 'object' ? all(p) : [])] : []
  const find = (test: (n: Node) => boolean) => all(tree).find(test)!.props as Record<string, unknown>
  const field = () => find(n => 'onAdd' in n.props) as { refs: { name: string }[]; problem: string | null; failed: boolean; onAdd: (f: unknown[]) => void; onRemove: (i: number) => void }
  const labelled = (label: string) => find(n => (n.props as { label?: string }).label === label)
  const size = () => ['Width', 'Height'].map(l => labelled(l).value)
  const type = (label: string, value: number) => { (labelled(label).onChange as (e: unknown) => void)({ target: { value: String(value) } }); render() }
  const generate = () => find(n => n.props.children as unknown === 'Generate').disabled
  const png = (name: string) => ({ name, type: 'image/png' })
  /** Dropped, all read once the page has had its turn. */
  const drop = (...names: string[]) => { field().onAdd(names.map(png)); render() }
  const settle = async () => { await new Promise(r => setTimeout(r, 0)); render() }
  const remove = (i: number) => { field().onRemove(i); render() }
  const model = (id: string, refImages: string, width = 1024, height = 1024, more: Record<string, unknown> = {}) =>
    chosen({ id, name: id, defaults: { width, height, refImages, ...more }, sizeBytes: 1, loaded: false })
  const chosen = (m: Record<string, unknown>) => {
    studio.current = { chosen: () => m, refresh: () => {} }
    render()
  }

  beforeEach(() => {
    cells = []
    streams.length = 0
    place.server = null
    place.hosted = false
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
      onerror = () => {}
      set src(url: string) {
        const sides = url.match(/\d+/g)
        if (!sides) { this.onerror(); return }
        ;[this.naturalWidth, this.naturalHeight] = sides.map(Number) as [number, number]
        this.onload()
      }
    })
    model('Qwen-Image-Edit 2511', 'required')
  })
  afterEach(() => vi.unstubAllGlobals())

  it('waits for an editor’s picture, with the backend’s words, which then sizes the image at the model’s pixels', async () => {
    expect(generate()).toBe(true)
    expect(field().problem).toBe('Qwen-Image-Edit 2511 edits an image: add a reference image')
    expect(field().failed).toBe(false)   // said as help: nothing has gone wrong yet
    drop('1600x900.png')
    await settle()
    expect(generate()).toBe(false)
    expect(size()).toEqual([1360, 768])
  })

  it('keeps the first one’s shape as more come, takes no more than four from two quick drops, and says so', async () => {
    model('FLUX.2 klein', 'optional', 768, 768)
    expect(generate()).toBe(false)
    drop('1024x1024.png', '900x1600.png', '1600x900.png')
    drop('800x600.png', '600x800.png', '640x480.png')
    await settle()
    expect(field().refs.map(r => r.name)).toEqual(['1024x1024.png', '900x1600.png', '1600x900.png', '800x600.png'])
    expect(field().problem).toBe('At most 4 reference images.')
    expect(field().failed).toBe(true)
    expect(size()).toEqual([768, 768])
  })

  it('holds to the preset’s own most, and says so when a change of model leaves too many', async () => {
    model('Qwen-Image-Edit 2511', 'required', 1024, 1024, { maxRefImages: 3 })
    drop('1024x1024.png', '900x1600.png', '1600x900.png', '800x600.png')
    await settle()
    expect(field().refs).toHaveLength(3)
    expect(field().problem).toBe('At most 3 reference images.')
    model('FLUX 3 Image Klein', 'optional', 1024, 1024, { maxRefImages: 10 })
    drop('600x800.png', '640x480.png')
    await settle()
    expect(field().refs).toHaveLength(5)
    expect(generate()).toBe(false)
    model('Qwen-Image-Edit 2511', 'required', 1024, 1024, { maxRefImages: 3 })
    expect(generate()).toBe(true)
    expect(field().problem).toBe('At most 3 reference images.')
  })

  it('takes them for a server’s model none of the presets here, as its traits there say', async () => {
    chosen({ id: 'image:org/editor', name: 'org/editor', defaults: {}, capabilities: ['image_edit'], sizeBytes: 1, loaded: true })
    expect(generate()).toBe(true)
    expect(field().problem).toBe('org/editor edits an image: add a reference image')
    drop('1024x1024.png')
    await settle()
    expect(generate()).toBe(false)
  })

  it('takes the next one’s shape when the first is removed, unless a size was typed', async () => {
    drop('1024x1024.png', '1600x900.png', '900x1600.png')
    await settle()
    remove(0)
    expect(size()).toEqual([1360, 768])
    type('Width', 512)
    remove(0)
    expect(size()).toEqual([512, 768])
  })

  it('is the first one’s again after a change of model, though a size was typed', async () => {
    drop('1600x900.png')
    await settle()
    type('Height', 512)
    model('FLUX.2 klein', 'optional', 768, 768)
    expect(size()).toEqual([1024, 576])
  })

  it('takes its size from the model chosen while a picture was still being read', async () => {
    const reads: (() => void)[] = []
    vi.stubGlobal('FileReader', class {
      result = ''
      onload = () => {}
      readAsDataURL(file: { name: string }) { this.result = file.name; reads.push(() => this.onload()) }
    })
    drop('1600x900.png')
    await settle()
    model('FLUX.2 klein', 'optional', 768, 768)
    reads.shift()!()
    await settle()
    expect(size()).toEqual([1024, 576])
  })

  it('lets go a picture read once a model that takes none is chosen, keeping that model’s size', async () => {
    const reads: (() => void)[] = []
    vi.stubGlobal('FileReader', class {
      result = ''
      onload = () => {}
      readAsDataURL(file: { name: string }) { this.result = file.name; reads.push(() => this.onload()) }
    })
    drop('1600x900.png')
    await settle()
    model('Z-Image Turbo', '', 768, 768)
    reads.shift()!()
    await settle()
    expect(size()).toEqual([768, 768])
    expect(all(tree).some(n => 'onAdd' in n.props)).toBe(false)
    model('Qwen-Image-Edit 2511', 'required')
    expect(field().refs).toEqual([])
    expect(size()).toEqual([1024, 1024])
  })

  it('keeps the pictures already in when a model with a smaller most is chosen while one more is read, and says so', async () => {
    const reads: (() => void)[] = []
    vi.stubGlobal('FileReader', class {
      result = ''
      onload = () => {}
      readAsDataURL(file: { name: string }) { this.result = file.name; reads.push(() => this.onload()) }
    })
    const held = async (most: number) => {
      model('FLUX 3 Image Klein', 'optional', 1024, 1024, { maxRefImages: 4 })
      while (field().refs.length) remove(0)
      drop('1024x1024.png', '900x1600.png', '1600x900.png')
      await settle()
      while (reads.length) { reads.shift()!(); await settle() }
      drop('800x600.png')
      await settle()
      model('Smaller', 'optional', 1024, 1024, { maxRefImages: most })
      reads.shift()!()
      await settle()
    }
    await held(3)
    expect(field().refs.map(r => r.name)).toEqual(['1024x1024.png', '900x1600.png', '1600x900.png'])
    expect(field().problem).toBe('At most 3 reference images.')
    await held(2)
    expect(field().refs.map(r => r.name)).toEqual(['1024x1024.png', '900x1600.png', '1600x900.png'])
    expect(field().problem).toBe('At most 2 reference images.')
  })

  it('refuses a picture too large for the backend, in its words, before sending', async () => {
    drop('9000x9000.png', '1024x1024.png')
    await settle()
    expect(field().refs.map(r => r.name)).toEqual(['1024x1024.png'])
    expect(field().problem).toBe('9000x9000.png is too large: at most 64 megapixels.')
    field().onAdd([{ name: 'huge.png', type: 'image/png', size: 48 << 20 }])
    await settle()
    expect(field().refs).toHaveLength(1)
    expect(field().problem).toBe('huge.png is too large: at most 47 MB.')
  })

  it('says which picture can’t be read, and keeps the rest', async () => {
    drop('broken.png', '1024x1024.png')
    await settle()
    expect(field().refs.map(r => r.name)).toEqual(['1024x1024.png'])
    expect(field().problem).toBe("broken.png can't be read as an image.")
  })

  describe('the prompt upsampler (fornax-studio#226)', () => {
    const upsampler = { onDisk: true, sizeBytes: 1, pull: { id: 'flux3-klein', with: ['pup'] }, command: 'fornax pull flux3-klein --with pup' }
    const upsampleField = () => find(n => n.type === UpsampleField) as { checked: boolean; onChange: (on: boolean) => void; upsampler: { onDisk: boolean } }
    const texts = () => all(tree).map(n => n.props.children).filter(c => typeof c === 'string')
    const go = () => { (find(n => n.props.children as unknown === 'Generate').onClick as () => void)(); render() }

    it('is offered only for a model whose preset has one', () => {
      expect(all(tree).some(n => n.type === UpsampleField)).toBe(false)
      model('FLUX 3 Image Klein', 'optional', 1024, 1024, { upsampler })
      expect(upsampleField().checked).toBe(false)
    })

    it('rewrites the prompt when ticked, says so while it does, and shows what the image was drawn from', async () => {
      model('FLUX 3 Image Klein', 'optional', 1024, 1024, { upsampler })
      upsampleField().onChange(true)
      render()
      go()
      expect(streams.map(s => [s.url, s.body.upsample])).toEqual([['/api/image', true]])
      streams[0]!.send('status', { state: 'upsampling', model: 'image:flux3-klein', sizeBytes: 1 })
      render()
      expect(texts()).toContain('Rewriting the prompt…')
      streams[0]!.send('status', { state: 'loading', model: 'FLUX 3 Image Klein', sizeBytes: 1 })
      render()
      expect(texts()).not.toContain('Rewriting the prompt…')
      streams[0]!.send('done', { url: '/api/outputs/a.png', file: 'a.png', width: 1024, height: 1024, steps: 4, cfg: 1, seed: 1, seconds: 1,
        secondsPerStep: 0.25, stub: false, revisedPrompt: 'A red fox, <b>bold</b>,\nin snow' })
      streams[0]!.end()
      await settle()
      expect(texts()).toContain('Drawn from the rewritten prompt')
      expect(texts()).toContain('A red fox, <b>bold</b>,\nin snow')   // as the model wrote it: text, never markup
    })

    it('stops saying it is rewriting at the first step, and after a failure', async () => {
      model('FLUX 3 Image Klein', 'optional', 1024, 1024, { upsampler })
      upsampleField().onChange(true)
      render()
      go()
      streams[0]!.send('status', { state: 'upsampling' })
      streams[0]!.send('progress', { step: 1, steps: 4, secondsPerStep: 1 })   // the image model already loaded: no status between
      render()
      expect(texts()).not.toContain('Rewriting the prompt…')
      streams[0]!.send('status', { state: 'upsampling' })
      streams[0]!.send('error', { message: 'The upsampler wrote nothing.' })
      streams[0]!.end()
      await settle()
      go()
      expect(texts()).not.toContain('Rewriting the prompt…')
    })

    it('leaves the download to Studio only here, unhosted; with a server, asks it to upsample', () => {
      model('FLUX 3 Image Klein', 'optional', 1024, 1024, { upsampler })
      const canPull = () => (upsampleField() as unknown as { canPull: boolean }).canPull
      expect(canPull()).toBe(true)
      place.hosted = true
      render()
      expect(canPull()).toBe(false)
      place.hosted = false
      place.server = 'http://127.0.0.1:8080'
      model('FLUX 3 Image Klein', 'optional', 1024, 1024, { upsampler: { ...upsampler, onDisk: null, pull: null } })
      expect(canPull()).toBe(false)
      upsampleField().onChange(true)
      render()
      go()
      expect(streams[0]!.body.upsample).toBe(true)
    })

    it('sends nothing of it when not ticked, or when the upsampler isn’t on disk', async () => {
      model('FLUX 3 Image Klein', 'optional', 1024, 1024, { upsampler })
      go()
      streams[0]!.send('done', { url: '/api/outputs/a.png', file: 'a.png', width: 1024, height: 1024, steps: 4, cfg: 1, seed: 1, seconds: 1,
        secondsPerStep: 0.25, stub: false, revisedPrompt: null })
      streams[0]!.end()
      await settle()
      expect(texts()).not.toContain('Drawn from the rewritten prompt')   // null here, absent from an older backend
      model('FLUX 3 Image Klein', 'optional', 1024, 1024, { upsampler: { ...upsampler, onDisk: false } })
      upsampleField().onChange(true)
      render()
      go()
      expect(streams.map(s => 'upsample' in s.body)).toEqual([false, false])
    })
  })
})

describe('stoppedImage (fornax-studio#143)', () => {
  it('says a server finishes the image anyway when the page stops waiting, and what stopping does here', () => {
    expect(stoppedImage('http://127.0.0.1:54154')).toBe("Stopped waiting. http://127.0.0.1:54154 finishes the image anyway, and it isn't shown here.")
    expect(stoppedImage(null)).toBe('Stopped. The backend cancels the image at its next step.')
  })
})
