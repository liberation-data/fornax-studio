import { createDesk } from '@liberation-data/desk'
import type { Frame, LayoutStore, SavedLayout } from '@liberation-data/desk'
import { describe, expect, it } from 'vitest'
import { OPENING, isRoomy, nextFrame, openingArea, openingFrame as frameAt, roomyDesk, stageRoom } from './placement'

// App.tsx's.
const LIMITS: Record<string, { minWidth: number; minHeight: number }> = {
  models: { minWidth: 720, minHeight: 360 },
  chat: { minWidth: 480, minHeight: 400 },
  image: { minWidth: 720, minHeight: 480 },
  sound: { minWidth: 720, minHeight: 480 },
  video: { minWidth: 760, minHeight: 520 },
  inspect: { minWidth: 860, minHeight: 520 },
  transcribe: { minWidth: 720, minHeight: 440 },
}
const openingFrame = (id: string, step: number, r: Frame) => frameAt(id, step, r, LIMITS)

const IDS = ['models', 'chat', 'image', 'sound', 'video', 'inspect']
/** A desk's room on a screen of this size, with the title bar, menu bar, dock and gaps taken off, as the app measures it. */
const room = (width: number, height: number): Frame => ({ x: 88, y: 12, width: width - 100, height: height - 90 })
const SCREENS: [string, Frame][] = [
  ['1920x1080', room(1920, 1080)], ['2560x1440', room(2560, 1440)], ['3840x2160', room(3840, 2160)], ['3440x1440', room(3440, 1440)], ['5120x1440', room(5120, 1440)],
]
const memory = () => {
  const kept = new Map<string, SavedLayout>()
  const store: LayoutStore = { load: type => kept.get(type), save: (type, layout) => void kept.set(type, layout) }
  return { kept, store }
}
const deskIn = (r: Frame | (() => Frame), store = memory().store) => roomyDesk(createDesk, LIMITS, typeof r === 'function' ? r : () => r, store)
const framesOf = (desk: ReturnType<typeof deskIn>) => desk.getState().windows.map(w => (w.mode === 'floating' ? w.frame : null))

describe('opening on a screen no larger than the area', () => {
  it.each([['1366x768', room(1366, 768)], ['1700x1090', room(1700, 1090)]])('%s: every window fills the desk, as it always has', (_, r) => {
    const { kept, store } = memory()
    const desk = deskIn(r, store)
    IDS.forEach(id => desk.open(id))
    expect(desk.getState().windows).toEqual(IDS.map(id => ({ id, mode: 'filled' })))
    // Nor is anything kept or brought back there: closed and opened again, a freed window fills it.
    desk.float('chat', { x: 20, y: 20, width: 500, height: 420 })
    desk.close('chat')
    desk.open('chat')
    expect(desk.getState().windows.at(-1)).toEqual({ id: 'chat', mode: 'filled' })
    expect(kept.size).toBe(0)
  })

  it('brings back no place from a larger screen', () => {
    const { store } = memory()
    store.save('chat', { mode: 'floating', frame: { x: 900, y: 300, width: 800, height: 600 } })
    const desk = deskIn(room(1366, 768), store)
    desk.open('chat')
    expect(desk.getState().windows).toEqual([{ id: 'chat', mode: 'filled' }])
  })
})

describe.each(SCREENS)('opening at %s', (_, r) => {
  it('keeps one, two and six windows inside a centred area, each at a place of its own', () => {
    const area = openingArea(r)
    expect(area.width).toBeLessThanOrEqual(OPENING.width)
    expect(area.height).toBeLessThanOrEqual(OPENING.height)
    expect(area.x - r.x).toBeCloseTo(r.x + r.width - (area.x + area.width))
    expect(area.y - r.y).toBeCloseTo(r.y + r.height - (area.y + area.height))
    const desk = deskIn(r)
    IDS.forEach(id => desk.open(id))
    const frames = framesOf(desk)
    frames.forEach((f, i) => {
      if (!f) throw new Error('filled')
      expect(f.x).toBeGreaterThanOrEqual(Math.floor(area.x))
      expect(f.y).toBeGreaterThanOrEqual(Math.floor(area.y))
      expect(f.x + f.width).toBeLessThanOrEqual(Math.ceil(area.x + area.width))
      expect(f.y + f.height).toBeLessThanOrEqual(Math.ceil(area.y + area.height))
      const limits = LIMITS[IDS[i] as string]
      expect(f.width).toBeGreaterThanOrEqual(limits?.minWidth ?? 0)
      expect(f.height).toBeGreaterThanOrEqual(limits?.minHeight ?? 0)
      // A cascade: each title bar clear of the one behind it.
      const before = frames[i - 1]
      if (before) expect(f.y - before.y).toBe(28)
    })
  })

  it('opens Chat narrow enough to read', () => {
    const desk = deskIn(r)
    desk.open('chat')
    expect(framesOf(desk)[0]?.width).toBeLessThanOrEqual(900)
  })
})

describe('an odd screen', () => {
  it('a short, wide one, or a tall, narrow one: in the area still, at no less than the minimum', () => {
    for (const r of [{ x: 88, y: 12, width: 2460, height: 560 }, { x: 88, y: 12, width: 980, height: 1800 }]) {
      for (const id of IDS) for (let slot = 0; slot < 6; slot++) {
        const f = openingFrame(id, slot, r)
        const area = openingArea(r)
        expect(f.x).toBeGreaterThanOrEqual(Math.floor(area.x))
        expect(f.x + f.width).toBeLessThanOrEqual(area.x + area.width)
        expect(f.y).toBeGreaterThanOrEqual(Math.floor(area.y))
        expect(f.y + f.height).toBeLessThanOrEqual(area.y + area.height)
        expect(f.width).toBeGreaterThanOrEqual(LIMITS[id]?.minWidth ?? 0)
        expect(f.height).toBeGreaterThanOrEqual(LIMITS[id]?.minHeight ?? 0)
      }
    }
  })
  it('gives a window it doesn\'t know a size too', () => {
    expect(openingFrame('constructor', 0, room(2560, 1440)).width).toBe(960)
    expect(openingFrame('chat#2', 0, room(2560, 1440)).width).toBe(860)
  })
  it('opens Sound as wide as the Song window was, as Image (fornax-studio#310)', () => {
    expect(openingFrame('sound', 0, room(2560, 1440)).width).toBe(1240)
  })
})

describe('the person\'s own choice', () => {
  const r = room(2560, 1440)

  it('is not moved or resized when another window opens', () => {
    const desk = deskIn(r)
    desk.open('chat')
    const mine = { x: 1500, y: 700, width: 900, height: 500 }
    desk.float('chat', mine)
    desk.open('models')
    expect(framesOf(desk)[0]).toEqual(mine)
  })

  it('is where the window opens again, over the whole screen, and after a restart', () => {
    const { store } = memory()
    const first = deskIn(r, store)
    first.setStage(() => ({ width: 2560, height: 1380 }))
    first.open('chat')
    const mine = { x: 1600, y: 800, width: 900, height: 500 }
    first.float('chat', mine)
    first.close('chat')
    first.open('chat')
    expect(framesOf(first)).toEqual([mine])
    const second = deskIn(r, store)
    second.setStage(() => ({ width: 2560, height: 1380 }))
    second.open('chat')
    expect(framesOf(second)).toEqual([mine])
  })

  it('to fill the desk is kept too, and lets go back to where the window was', () => {
    const { store } = memory()
    const desk = deskIn(r, store)
    desk.open('chat')
    const [at] = framesOf(desk)
    desk.toggleMode('chat')
    expect(desk.getState().windows).toEqual([{ id: 'chat', mode: 'filled' }])
    desk.toggleMode('chat')
    expect(framesOf(desk)).toEqual([at])
    desk.toggleMode('chat')
    desk.close('chat')
    desk.open('chat')
    expect(desk.getState().windows).toEqual([{ id: 'chat', mode: 'filled' }])
  })

  it('is asked for by the caller: a frame, a mode', () => {
    const desk = deskIn(r)
    desk.open('chat', { mode: 'filled' })
    desk.open('models', { frame: { x: 1, y: 2, width: 800, height: 400 } })
    expect(desk.getState().windows).toEqual([{ id: 'chat', mode: 'filled' }, { id: 'models', mode: 'floating', frame: { x: 1, y: 2, width: 800, height: 400 } }])
  })
})

describe('the cascade', () => {
  const r = room(2560, 1440)
  it('takes the step a closed or moved window left, and goes round when all are taken', () => {
    const desk = deskIn(r)
    desk.open('models')
    desk.open('chat')
    desk.open('image')
    desk.close('chat')
    desk.open('video')
    expect(framesOf(desk)[2]).toEqual(openingFrame('video', 1, r))
    const all = deskIn(r)
    const ids = ['a', 'b', 'c', 'd', 'e', 'f']
    ids.forEach(id => all.open(id))
    expect(nextFrame(all.getState(), 'g', r, LIMITS)).toEqual(openingFrame('g', 0, r))
  })

  it('only brings forward a window already open', () => {
    const desk = deskIn(r)
    desk.open('models')
    desk.open('chat')
    const before = framesOf(desk)
    desk.open('models')
    expect(framesOf(desk)).toEqual(before)
    expect(desk.getState().stack.at(-1)).toBe('models')
  })

  it('places a second window of a kind as well', () => {
    const desk = deskIn(r)
    desk.open('chat')
    expect(desk.openInstance('chat')).toBe('chat#2')
    expect(framesOf(desk)).toEqual([openingFrame('chat', 0, r), openingFrame('chat#2', 1, r)])
    const [a, b] = framesOf(desk)
    expect([(b?.x ?? 0) - (a?.x ?? 0), (b?.y ?? 0) - (a?.y ?? 0)]).toEqual([32, 28])
  })

  it('fills the desk with a second window on a desk no larger than the area, as with the first', () => {
    const desk = deskIn(room(1366, 768))
    desk.open('chat')
    expect(desk.openInstance('chat')).toBe('chat#2')
    expect(desk.getState().windows).toEqual([{ id: 'chat', mode: 'filled' }, { id: 'chat#2', mode: 'filled' }])
  })

  it('opens a second window where its kind was kept, a step on, and as asked: a mode, a frame, a route', () => {
    const { store } = memory()
    const kept = { x: 1600, y: 800, width: 900, height: 500 }
    store.save('chat', { mode: 'floating', frame: kept })
    const desk = deskIn(r, store)
    desk.setStage(() => ({ width: 2560, height: 1380 }))
    desk.open('chat')
    desk.openInstance('chat')
    expect(framesOf(desk)).toEqual([kept, { ...kept, x: kept.x + 32, y: kept.y + 28 }])
    const asked = deskIn(r)
    const frame = { x: 1, y: 2, width: 800, height: 400 }
    asked.openInstance('models', { frame })
    asked.openInstance('models', { mode: 'filled', route: 'get' })
    expect(asked.getState().windows).toEqual([{ id: 'models', mode: 'floating', frame }, { id: 'models#2', mode: 'filled' }])
    expect(asked.getState().routes?.['models#2']).toBe('get')
  })
})

describe('stageRoom', () => {
  it('is the stage inside its padding, and none before there is one', () => {
    const view = { getComputedStyle: () => ({ paddingLeft: '88px', paddingRight: '12px', paddingTop: '12px', paddingBottom: '10px' }) }
    const doc = (stage: unknown) => ({ defaultView: view, querySelector: () => stage }) as unknown as Document
    expect(stageRoom(doc({ clientWidth: 2000, clientHeight: 1200 }))).toEqual({ x: 88, y: 12, width: 1900, height: 1178 })
    expect(stageRoom(doc(null))).toEqual({ x: 0, y: 0, width: 0, height: 0 })
    expect(isRoomy({ x: 0, y: 0, width: 1600, height: 1000 })).toBe(false)
    expect(isRoomy({ x: 0, y: 0, width: 1600, height: 1001 })).toBe(true)
    expect(isRoomy({ x: 0, y: 0, width: 1601, height: 100 })).toBe(true)
  })
})
