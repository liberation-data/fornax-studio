import type { Kind, Model } from './api'
import { listState } from './modelList'

/**
 * The Models window lists a model once, whatever it does: the backend lists a set once per kind (`chat:qwen3-vl-4b` and
 * `vision:qwen3-vl-4b`, each loaded on its own), and a group holds those entries, in the order they are listed.
 */
export interface ModelGroup {
  /** What follows the kind in each of its ids: the catalogue set (`qwen3-vl-4b`), or the reference a server serves. */
  readonly key: string
  readonly models: readonly [Model, ...Model[]]
}

/** A kind as the Models window names it. */
export const KIND_WORDS: Record<Kind, string> = {
  chat: 'Chat', image: 'Image', song: 'Sound', video: 'Video', vision: 'Vision', transcription: 'Transcription', embedding: 'Embedding',
  speech: 'Speech', stems: 'Stems', rerank: 'Rerank',
}

/** The group a model's id puts it in: what follows its kind, case aside, as a server's ids are matched. */
export const groupKey = (id: string): string => id.slice(id.indexOf(':') + 1).toLowerCase()

/** `models` grouped by set, each group where its first entry is listed. */
export function groupModels(models: readonly Model[]): ModelGroup[] {
  const byKey = new Map<string, Model[]>()
  for (const m of models) {
    const key = groupKey(m.id)
    const group = byKey.get(key)
    if (group) group.push(m)
    else byKey.set(key, [m])
  }
  return [...byKey].map(([key, [first, ...rest]]) => ({ key, models: [first as Model, ...rest] }))
}

/** The groups of `models` with an entry in `shown` (the segment's and the search's): each whole, with every kind it does. */
export function groupsShown(models: readonly Model[], shown: readonly Model[]): ModelGroup[] {
  const ids = new Set(shown.map(m => m.id))
  return groupModels(models).filter(g => g.models.some(m => ids.has(m.id)))
}

/** The kinds a group's model does, as a list says them: "Chat, Vision". */
export const groupKinds = (g: ModelGroup): string => g.models.map(m => KIND_WORDS[m.kind]).join(', ')

/** A group's size: its largest entry's (a vision model's files include the chat model's), or -1 where none is known. */
export const groupSize = (g: ModelGroup): number => Math.max(...g.models.map(m => m.sizeBytes))

/** Whether any of a group's entries is pinned: kept loaded on the server. */
export const groupPinned = (g: ModelGroup): boolean => g.models.some(m => m.pinned === true)

/** A group's name: its first entry's (each kind of a set has the set's title). */
export const groupName = (g: ModelGroup): string => g.models[0].name

const RANK = { red: 3, amber: 2, green: 1, off: 0 } as const

/**
 * A group's light in the list, and what its tooltip says: the most pressing of its entries' (failed or missing, then
 * busy, then loaded, else off); the words are the one entry's, or each kind's where there are several. An entry whose
 * last Load, Unload or Pin `failed` is lit red, its state said with the failure (the detail says why); one of a kind
 * `held` back where models run now is not available now.
 */
export function groupState(g: ModelGroup, pending: (id: string) => boolean, server: string | null,
  failed: (id: string) => boolean = () => false, held: Partial<Record<Kind, string>> = {}): { color: 'green' | 'amber' | 'off' | 'red'; words: string } {
  const states = g.models.map(m => {
    const s = listState(m, pending(m.id), server, held[m.kind] ?? null)
    return { kind: m.kind, ...(failed(m.id) ? { color: 'red' as const, words: `${s.words} · Failed` } : s) }
  })
  const color = states.reduce((a, s) => (RANK[s.color] > RANK[a] ? s.color : a), 'off' as keyof typeof RANK)
  const words = states.length === 1 ? (states[0] as { words: string }).words : states.map(s => `${KIND_WORDS[s.kind]}: ${s.words}`).join(' · ')
  return { color, words }
}

/** The group shown in the detail: the one chosen while the list still has it, else none. */
export const chosenGroup = (groups: readonly ModelGroup[], key: string | null): ModelGroup | null =>
  (key === null ? null : groups.find(g => g.key === key) ?? null)
