import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { INSTRUMENTAL, MODES, Sound, isYue2, musicRefusal, songRequest, stoppedSong } from './Sound'
import { licenseName } from './parts'

const { studio, hooks, stream } = vi.hoisted(() => ({
  studio: { current: {} as Record<string, unknown> },
  // What the window's requests sent, the events each is answered with, and a wait before the answer, when there is one.
  stream: { sent: [] as Record<string, unknown>[], events: [] as { event: string; data: unknown }[], wait: null as Promise<void> | null },
  // React's hooks as the window's own, when it is driven: there is no DOM here for React to do it.
  hooks: { current: null as null | Record<'useState' | 'useRef' | 'useEffect' | 'useCallback', (...args: never[]) => unknown> },
}))
vi.mock('react', async original => {
  const react = await original<Record<string, (...args: never[]) => unknown>>()
  const own = (name: 'useState' | 'useRef' | 'useEffect' | 'useCallback') => (...args: never[]) => (hooks.current ?? react)[name]!(...args)
  return { ...react, useState: own('useState'), useRef: own('useRef'), useEffect: own('useEffect'), useCallback: own('useCallback') }
})
vi.mock('./state', () => ({ useStudio: () => studio.current, useFinished: () => () => {} }))
vi.mock('./usePlacement', async original => ({ ...await original<object>(), usePlacement: () => undefined }))
// No desktop app's server choice here: the window's placement is read as it opens.
vi.mock('./ServerChoice', () => ({ useServerChoice: () => null }))
vi.mock('./sse', () => ({
  postStream: async (_url: string, body: Record<string, unknown>, onEvent: (e: unknown) => void) => {
    stream.sent.push(body)
    if (stream.wait) await stream.wait
    stream.events.forEach(onEvent)
  },
}))

const form = { caption: ' country rock ', lyrics: '[Verse]\nla', duration: 30, bpm: 96, keyscale: ' ', steps: 8, seed: '' }

describe('songRequest', () => {
  it('sends ACE-Step the tempo, key and steps', () => {
    expect(songRequest('song:acestep-turbo', form, 'acestep.cpp')).toEqual({
      model: 'song:acestep-turbo', caption: 'country rock', lyrics: '[Verse]\nla', duration: 30, seed: -1, bpm: 96, keyscale: 'C major', steps: 8,
    })
  })

  it('sends YuE2 its style, lyrics, length and seed alone', () => {
    expect(isYue2('yue2.cpp')).toBe(true)
    expect(songRequest('song:yue2-3b', { ...form, seed: '42' }, 'yue2.cpp')).toEqual({
      model: 'song:yue2-3b', caption: 'country rock', lyrics: '[Verse]\nla', duration: 30, seed: 42,
    })
  })

  it('names a license by what comes before its words', () => {
    expect(licenseName('CC BY-NC 4.0: no commercial use of the weights or of what they make')).toBe('CC BY-NC 4.0')
    expect(licenseName('MIT')).toBe('MIT')
  })
})

describe('stoppedSong (fornax-studio#143)', () => {
  it('says a server finishes the song anyway when the page stops waiting, and what stopping does here', () => {
    expect(stoppedSong('http://127.0.0.1:54154')).toBe("Stopped waiting. http://127.0.0.1:54154 finishes the song anyway, and it isn't shown here.")
    expect(stoppedSong(null)).toContain('The backend finishes the song anyway')
    // In Music mode it names the music (fornax-studio#310).
    expect(stoppedSong('http://127.0.0.1:54154', 'music')).toBe("Stopped waiting. http://127.0.0.1:54154 finishes the music anyway, and it isn't shown here.")
    expect(stoppedSong(null, 'music')).toContain('The backend finishes the music anyway')
  })
})

describe('the Sound window\'s modes (fornax-studio#310)', () => {
  it('offers Song then Music; stems and effects wait until Studio runs them', () => {
    expect(MODES.map(m => m.label)).toEqual(['Song', 'Music'])
  })

  it('asks ACE-Step for music with no voice by its instrumental lyrics', () => {
    expect(songRequest('song:acestep-turbo', { ...form, lyrics: INSTRUMENTAL }, 'acestep.cpp').lyrics).toBe('[Instrumental]')
  })

  it('refuses YuE2 for music, saying what to choose instead', () => {
    expect(musicRefusal({ name: 'YuE2 3B', engine: 'yue2.cpp' })).toBe('YuE2 3B only makes songs with lyrics. For music, choose an ACE-Step model.')
    expect(musicRefusal({ name: 'ACE-Step 1.5 turbo', engine: 'acestep.cpp' })).toBeNull()
    expect(musicRefusal(undefined)).toBeNull()
  })
})

describe('the Sound window, driven (fornax-studio#310)', () => {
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
    tree = Sound()
    effects.forEach(f => f())
    hooks.current = null
    if (effects.length) render()
  }
  const all = (node: unknown): Node[] => Array.isArray(node) ? node.flatMap(all)
    : node && typeof node === 'object' && 'props' in node
      ? [node as Node, ...Object.values((node as Node).props).flatMap(p => p && typeof p === 'object' ? all(p) : [])] : []
  const find = (test: (n: Node) => boolean) => all(tree).find(test) as { props: Record<string, unknown> } | undefined
  const field = (label: string) => find(n => (n.props as { label?: string }).label === label)
  const generateButton = () => find(n => n.props.children as unknown === 'Generate')
  const choose = (mode: string) => { (field('Make')!.props.onChange as (v: string) => void)(mode); render() }
  const style = () => field('Style')!.props.value
  const generate = async () => {
    (generateButton()!.props.onClick as () => void)()
    await new Promise(r => setTimeout(r, 0))
    render()
  }
  const made = () => all(tree).filter(n => n.type === 'article').map(n => (n.props as Record<string, unknown>)['aria-label'])
  const done = (url: string) => [{ event: 'done', data: { url, file: url, seconds: 1, audioSeconds: 30, realtime: 30, seed: 1 } }]
  const model = (engine: string, name = engine) => {
    const m = { id: `song:${engine}`, name, engine, sizeBytes: 1, loaded: false }
    studio.current = { chosen: () => m, refresh: () => {} }
  }

  beforeEach(() => {
    vi.stubGlobal('window', { setInterval: () => 0, clearInterval: () => {} })
    cells = []
    stream.sent = []
    stream.wait = null
    model('acestep.cpp', 'ACE-Step 1.5 turbo')
    render()
  })
  afterEach(() => vi.unstubAllGlobals())

  it('asks for music with the instrumental lyrics and the music\'s own style, and labels what it made by its mode after a switch', async () => {
    choose('music')
    expect(field('Lyrics')).toBeUndefined()
    stream.events = done('/out/a.wav')
    await generate()
    expect(stream.sent[0]).toMatchObject({ lyrics: INSTRUMENTAL, caption: style() })
    expect(made()).toEqual(['Music 1'])
    choose('song')
    stream.events = done('/out/b.wav')
    await generate()
    expect(stream.sent[1]!.lyrics).not.toBe(INSTRUMENTAL)
    expect(made()).toEqual(['Song 2', 'Music 1'])
  })

  it('keeps each mode\'s style through a switch', () => {
    (field('Style')!.props.onChange as (e: unknown) => void)({ target: { value: 'sea shanty' } })
    render()
    choose('music')
    expect(style()).not.toBe('sea shanty')
    choose('song')
    expect(style()).toBe('sea shanty')
  })

  it('refuses YuE2 for music inline, with Generate off, and sends nothing', async () => {
    model('yue2.cpp', 'YuE2 3B')
    render()
    expect(generateButton()!.props.disabled).toBe(false)
    choose('music')
    expect(find(n => n.props.role as unknown === 'alert')!.props.children).toBe('YuE2 3B only makes songs with lyrics. For music, choose an ACE-Step model.')
    expect(generateButton()!.props.disabled).toBe(true)
    await generate()
    expect(stream.sent).toEqual([])
  })

  it('can\'t change mode while making a track', async () => {
    let answer = () => {}
    stream.wait = new Promise(r => { answer = r })
    stream.events = done('/out/c.wav')
    ;(generateButton()!.props.onClick as () => void)()
    render()
    expect(field('Make')!.props.disabled).toBe(true)
    answer()
    await new Promise(r => setTimeout(r, 0))
    render()
    expect(field('Make')!.props.disabled).toBe(false)
    expect(made()).toEqual(['Song 1'])
  })
})
