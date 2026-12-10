'use client'

import { Alert } from '@liberation-data/desk/react'
import type { ReactElement } from 'react'
import type { Model } from './api'

/** What is asked before a pinned model is let go of: an unload, or an unpin. */
export type PinnedAsk = 'unload' | 'unpin'

/** A pinned model's unload or unpin waiting for the person to say yes: the model, and which. */
export interface PinnedAsking {
  readonly id: string
  readonly what: PinnedAsk
}

/**
 * The model a question is still about, as the list has it now, or null once the question no longer holds: the model is
 * gone, no longer pinned, or (for an unload) no longer loaded. Held by id, as a context size is (stillSizing), so a
 * question about a model unloaded or unpinned elsewhere meanwhile goes, rather than asking about a pin it no longer has.
 */
export function stillAsking(asking: PinnedAsking | null, models: readonly Model[]): Model | null {
  const m = asking === null ? undefined : models.find(x => x.id === asking.id)
  return m && m.pinned && (asking?.what === 'unpin' || m.loaded) ? m : null
}

/**
 * The confirmation asked before a pinned model named `name` is unloaded or unpinned, in the words decided on #97.
 * An unpinned model unloads without asking.
 */
export function pinnedAsk(what: PinnedAsk, name: string): { title: string; message: string; confirmLabel: string; cancelLabel: string } {
  return what === 'unload'
    ? {
        title: `Unload ${name}?`,
        message: 'This model is pinned. Pinning keeps it loaded with its memory set aside, so requests to it start straight away'
          + ' and nothing else can take memory that other work depends on. If you unload it, the next request has to load it'
          + ' again, and that memory may be gone by then.',
        confirmLabel: 'Unload anyway',
        cancelLabel: 'Keep loaded',
      }
    : {
        title: `Unpin ${name}?`,
        message: 'Pinning keeps this model loaded with its memory set aside, so requests to it start straight away and nothing'
          + ' else can take memory that other work depends on. Once unpinned, Studio may unload it when another model needs the'
          + ' room.',
        confirmLabel: 'Unpin',
        cancelLabel: 'Keep pinned',
      }
}

/**
 * Asks before a pinned model is unloaded or unpinned. Keeping it is the default: the Alert is destructive, so focus starts
 * on Keep and Return keeps it.
 */
export function PinnedConfirm({ what, name, onKeep, onGo }: {
  what: PinnedAsk
  name: string
  onKeep: () => void
  onGo: () => void
}): ReactElement {
  const ask = pinnedAsk(what, name)
  return <Alert open destructive title={ask.title} message={ask.message} confirmLabel={ask.confirmLabel} cancelLabel={ask.cancelLabel}
    onCancel={onKeep} onConfirm={onGo} />
}
