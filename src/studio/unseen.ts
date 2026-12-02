import { focusedId, isOpen, windowType } from '@liberation-data/desk'
import type { DeskState, WindowId } from '@liberation-data/desk'
import type { DockEntry } from '@liberation-data/desk/react'

/*
 * Results the person hasn't looked at yet, counted on their window's dock item. A result is seen when its window is
 * focused (frontmost, not minimised) while the page itself is looked at (pageAttended): each window shows its newest
 * result as it finishes. One that finishes while its window is like that is seen as it arrives, and never counted.
 *
 * Kept for this visit only. A window keeps its results in its own state, so closing it lets them go, and so does a
 * restart: a count kept past either would point at nothing. When Studio has a gallery to open them from, keep this.
 */

/** The ids of each window's unseen results, newest first, by the window's type (its dock item's id). */
export type Unseen = Readonly<Record<string, readonly string[]>>

export const NONE: Unseen = {}

/**
 * Whether the page is being looked at, by Desk's rule (`attended`, in its core/attention): the tab showing and the app
 * focused. Showing alone isn't enough: an Electron window behind another app's still reports itself visible.
 */
export const pageAttended = (page: Pick<Document, 'hidden' | 'hasFocus'>): boolean => !page.hidden && page.hasFocus()

/** Whether a window's results are in front of the person now. */
export const inView = (desk: DeskState, window: WindowId, pageShown: boolean): boolean => pageShown && focusedId(desk) === window

/** A result a window has finished: unseen, unless the window is in view as it arrives. The same id is counted once. */
export function finished(unseen: Unseen, window: WindowId, result: string, seen: boolean): Unseen {
  const type = windowType(window)
  const ids = unseen[type] ?? []
  if (seen || ids.includes(result)) return unseen
  return { ...unseen, [type]: [result, ...ids] }
}

/**
 * The counts once the desk or the page has changed: the window in view has been seen, and a window that has closed
 * took its results with it. The same object when nothing changed, so it can be set from an effect.
 */
export function settle(unseen: Unseen, desk: DeskState, pageShown: boolean): Unseen {
  const shown = pageShown ? focusedId(desk) : null
  const gone = Object.keys(unseen).filter(type => (shown !== null && windowType(shown) === type) || !isOpen(desk, type))
  if (gone.length === 0) return unseen
  return Object.fromEntries(Object.entries(unseen).filter(([type]) => !gone.includes(type)))
}

/** What a window's results are called, as its window calls them: one and many. */
const WORDS: Readonly<Record<string, readonly [string, string]>> = {
  image: ['image', 'images'],
  song: ['song', 'songs'],
  video: ['clip', 'clips'],
  transcribe: ['transcript', 'transcripts'],
}

/** "1 new image", "2 new images": a badge's count in words, for a screen reader. */
export function unseenWords(window: WindowId, count: number): string {
  const [one, many] = WORDS[windowType(window)] ?? ['result', 'results']
  return `${count} new ${count === 1 ? one : many}`
}

/**
 * The dock with each item's unseen count as its badge. Desk names an item by its label alone, so the count goes into
 * the label too, in words ("Image, 2 new images"): a screen reader hears it, and the tip under the pointer says it.
 */
export function badged(entries: readonly DockEntry[], unseen: Unseen): readonly DockEntry[] {
  return entries.map(entry => {
    if (entry.type !== 'item') return entry
    const count = unseen[windowType(entry.window ?? entry.id)]?.length ?? 0
    if (count === 0) return entry
    return { ...entry, badge: count, label: `${entry.label}, ${unseenWords(entry.window ?? entry.id, count)}` }
  })
}
