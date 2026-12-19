import { isOpen, windowType } from '@liberation-data/desk'
import type { DeskState, WindowId } from '@liberation-data/desk'
import type { DockEntry } from '@liberation-data/desk/react'

/*
 * Results the person hasn't looked at yet, counted on their window's dock item. A result is seen when its window is
 * looked at, by Desk's rule (`attended`, in its core/attention): the window in front, the tab showing and the app
 * focused, so one that finishes while Studio is behind another app still counts. Each window shows its newest result
 * as it finishes, so one that finishes while its window is looked at is seen as it arrives, and never counted.
 *
 * Kept for this visit only. A window keeps its results in its own state, so closing it lets them go, and so does a
 * restart: a count kept past either would point at nothing. When Studio has a gallery to open them from, keep this.
 */

/** The ids of each window's unseen results, newest first, by the window's id: a second image window has its own. */
export type Unseen = Readonly<Record<WindowId, readonly string[]>>

export const NONE: Unseen = {}

/** A result a window has finished: unseen, unless the window is looked at as it arrives. The same id is counted once. */
export function finished(unseen: Unseen, window: WindowId, result: string, seen: boolean): Unseen {
  const ids = unseen[window] ?? []
  if (seen || ids.includes(result)) return unseen
  return { ...unseen, [window]: [result, ...ids] }
}

/** The counts once a window has been looked at: its results have been seen. */
export function seen(unseen: Unseen, window: WindowId): Unseen {
  if (!(window in unseen)) return unseen
  const { [window]: _, ...rest } = unseen
  return rest
}

/**
 * The counts once the desk has changed: a window that has closed took its results with it. The same object when
 * nothing changed, so it can be set from an effect.
 */
export function settle(unseen: Unseen, desk: DeskState): Unseen {
  const gone = Object.keys(unseen).filter(window => !isOpen(desk, window))
  if (gone.length === 0) return unseen
  return Object.fromEntries(Object.entries(unseen).filter(([window]) => !gone.includes(window)))
}

/** What a window's results are called, as its window calls them: one and many. */
// A Map, so a window kind named like an inherited property (`constructor`) finds no words, not a function (fornax-studio#85).
const WORDS: ReadonlyMap<string, readonly [string, string]> = new Map([
  ['image', ['image', 'images']],
  ['sound', ['track', 'tracks']],
  ['video', ['clip', 'clips']],
  ['transcribe', ['transcript', 'transcripts']],
])

/** "1 new image", "2 new images": a badge's count in words, for a screen reader. */
export function unseenWords(window: WindowId, count: number): string {
  const [one, many] = WORDS.get(windowType(window)) ?? ['result', 'results']
  return `${count} new ${count === 1 ? one : many}`
}

/**
 * The dock with each item's unseen count as its badge: all of its kind's windows', summed. Desk names an item by its label alone, so the count goes into
 * the label too, in words ("Image, 2 new images"): a screen reader hears it, and the tip under the pointer says it.
 */
export function badged(entries: readonly DockEntry[], unseen: Unseen): readonly DockEntry[] {
  return entries.map(entry => {
    if (entry.type !== 'item') return entry
    const type = windowType(entry.window ?? entry.id)
    const count = Object.entries(unseen).reduce((sum, [window, ids]) => windowType(window) === type ? sum + ids.length : sum, 0)
    if (count === 0) return entry
    return { ...entry, badge: count, label: `${entry.label}, ${unseenWords(entry.window ?? entry.id, count)}` }
  })
}
