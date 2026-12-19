import { localLayoutStore, windowType } from '@liberation-data/desk'
import type { Desk, DeskOptions, DeskState, Frame, LayoutStore, OpenOptions, WindowId, WindowLimits } from '@liberation-data/desk'

/*
 * Where Studio's windows open (fornax-studio#30). Desk opens a window filling the desk, which on a large screen is too
 * spread out. So on a desk larger than OPENING, a window the person hasn't placed opens free, at its preferred size,
 * stepping as Desk's cascade does inside an area of that size in the middle. No maximum: it still moves, resizes and
 * fills the whole desk. Desk 0.52's preferred sizes place differently: in the unused space nearest the middle of the
 * whole desk (side by side on an ultrawide), and free on a desk below OPENING too, so #30 still needs this file. Studio
 * declares no preferredWidth or preferredHeight, which would have Desk place its windows as well.
 */

/** The largest area windows open in. */
export const OPENING = { width: 1600, height: 1000 }
const HEIGHT = 820
export const WIDTHS: Readonly<Record<string, number>> = { models: 1080, chat: 860, image: 1240, sound: 1240, video: 1280, inspect: 1320, transcribe: 1080, logs: 1120, memory: 760, anatomy: 1240 }

// Desk's cascade.
const STEP = { x: 32, y: 28 }
const STEPS = 6
/** The step that is in the middle, across: the third, so a few windows are centred, not only the first. */
const MIDDLE = 2

export type Limits = Readonly<Record<string, WindowLimits>>

/** A window's limits, by its kind (`chat#2` is a chat), from the table's own keys only: `constructor` is no kind. */
export const limitsOfKind = (limits: Limits, id: WindowId): WindowLimits | null => new Map(Object.entries(limits)).get(windowType(id)) ?? null

export const isRoomy = (room: Frame): boolean => room.width > OPENING.width || room.height > OPENING.height

/** The area windows open in: in the middle of the desk's room, and no larger than OPENING. */
export function openingArea(room: Frame): Frame {
  const width = Math.min(room.width, OPENING.width)
  const height = Math.min(room.height, OPENING.height)
  return { x: room.x + (room.width - width) / 2, y: room.y + (room.height - height) / 2, width, height }
}

/** Where a window opens at a step of the cascade, inside the area. */
export function openingFrame(id: WindowId, step: number, room: Frame, limits: Limits): Frame {
  const area = openingArea(room)
  const type = windowType(id)
  const min = limitsOfKind(limits, id)
  // Its preferred length or what the cascade leaves of the area, but no less than its minimum, nor more than the area.
  const fit = (wanted: number, length: number, steps: number, least = 0) => Math.min(length, Math.max(least, Math.min(wanted, length - steps)))
  const fall = (STEPS - 1) * STEP.y
  const width = fit(new Map(Object.entries(WIDTHS)).get(type) ?? 960, area.width, 2 * (STEPS - 1 - MIDDLE) * STEP.x, min?.minWidth)
  const height = fit(HEIGHT, area.height, fall, min?.minHeight)
  const inside = (at: number, start: number, room: number) => Math.round(Math.max(start, Math.min(at, start + room)))
  return {
    x: inside(area.x + (area.width - width) / 2 + (step - MIDDLE) * STEP.x, area.x, area.width - width),
    y: inside(area.y + (area.height - height - fall) / 2 + step * STEP.y, area.y, area.height - height),
    width,
    height,
  }
}

/** The first step of the cascade with no window still on it; it goes round when all are taken, as Desk's does. */
export function nextFrame(state: DeskState, id: WindowId, room: Frame, limits: Limits): Frame {
  const taken = (step: number) => state.windows.some(w => {
    const at = openingFrame(w.id, step, room, limits)
    return w.mode === 'floating' && w.frame.x === at.x && w.frame.y === at.y
  })
  const free = Array.from({ length: STEPS }, (_, step) => step).find(step => !taken(step))
  return openingFrame(id, free ?? state.windows.length % STEPS, room, limits)
}

/** The desk's room as it is on screen, inside the padding that makes way for the dock. */
export function stageRoom(doc: Document = document): Frame {
  const stage = doc.querySelector('[data-desk-stage]')
  if (!stage || !doc.defaultView) return { x: 0, y: 0, width: 0, height: 0 }
  const style = doc.defaultView.getComputedStyle(stage)
  const [left = 0, right = 0, top = 0, bottom = 0] = [style.paddingLeft, style.paddingRight, style.paddingTop, style.paddingBottom].map(p => parseFloat(p) || 0)
  return { x: left, y: top, width: stage.clientWidth - left - right, height: stage.clientHeight - top - bottom }
}

/**
 * A desk whose windows open as above, whatever opens them: the dock, a menu, a button. Where the person puts a window is
 * kept by Desk, and opened again, on a roomy desk only: on any other nothing changes.
 */
export function roomyDesk(
  create: (options: DeskOptions) => Desk,
  limits: Limits,
  room: () => Frame = () => stageRoom(),
  store: LayoutStore = localLayoutStore('fornax-studio'),
): Desk {
  const layouts: LayoutStore = {
    load: type => (isRoomy(room()) ? store.load(type) : undefined),
    save: (type, layout) => {
      if (isRoomy(room())) store.save(type, layout)
    },
  }
  const desk = create({ layouts })
  // What a window of this kind opens with: as asked, as kept, or free at the next step. The frame depends only on the kind.
  const opening = (id: WindowId, options: OpenOptions): OpenOptions => {
    const placed = options.mode !== undefined || options.frame !== undefined || layouts.load(windowType(id)) !== undefined
    return placed || !isRoomy(room()) ? options : { ...options, mode: 'floating', frame: nextFrame(desk.getState(), id, room(), limits) }
  }
  return {
    ...desk,
    open: (id, options = {}) => desk.open(id, opening(id, options)),
    // Desk's own openInstance opens through its own open, not this one (since 0.51), so a second window is placed here too.
    openInstance: (type, options = {}) => desk.openInstance(type, opening(type, options)),
  }
}
