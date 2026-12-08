import { parseModel } from './modelReference'

/**
 * The models a person added by reference ("Added by you"), remembered in this browser or app: each with the licence its
 * card stated when they accepted it, so the list says what they agreed to. Forgetting one here leaves its files where
 * they are (the cache, or the server's disk).
 */
export interface AddedModel {
  /** The reference, as the backend downloads it (`org/name[@revision][:TAG]`). */
  readonly ref: string
  /** The licence as the card stated it when it was added, or null: not stated. */
  readonly license: string | null
  readonly licenseLink: string | null
  readonly cardUrl: string
  /** The files the reference picked, by path in the repo: the first is the one Chat loads. */
  readonly files: readonly string[]
  /** Where its files went: null for this computer's cache, else the server's URL. */
  readonly server: string | null
  /** When it was added, as an ISO date and time. */
  readonly added: string
  /**
   * What the lookup said it is (`chat`, `embedding`, …), which sorts it into its segment and is the kind a server lists it
   * by (`<kind>:<ref>`); null when the lookup couldn't tell, and for one added before Studio kept it.
   */
  readonly kind: string | null
}

export const ADDED_KEY = 'fornax-studio.added-models'

const text = (v: unknown): v is string => typeof v === 'string'
const textOrNull = (v: unknown): v is string | null => v === null || text(v)
const webLink = (v: unknown): v is string => text(v) && /^https?:\/\//.test(v)

/**
 * A lookup's kind as an added model keeps it: a kind's word (`embedding`, `rerank`), else null, read as unknown. The same
 * when it is added as when it is read back, so a model isn't sorted one way until the window is opened again.
 */
export const addedKind = (v: unknown): string | null => (text(v) && /^[a-z_]+$/.test(v) ? v : null)

/** One entry as kept, or null when it isn't one (an older or hand-edited store): never a reference the parser refuses. */
function entry(v: unknown): AddedModel | null {
  if (typeof v !== 'object' || v === null) return null
  const e = v as Record<string, unknown>
  if (!text(e.ref) || !('ref' in parseModel(e.ref)) || !textOrNull(e.license) || !webLink(e.cardUrl) || !text(e.added)) return null
  if (!Array.isArray(e.files) || !e.files.every(text) || !textOrNull(e.server)) return null
  return {
    ref: e.ref, license: e.license, licenseLink: webLink(e.licenseLink) ? e.licenseLink : null, cardUrl: e.cardUrl,
    files: e.files, server: e.server, added: e.added, kind: addedKind(e.kind),
  }
}

const storage = (): Storage | null => {
  try { return typeof window === 'undefined' ? null : window.localStorage } catch { return null }
}

/** What is remembered, newest first; nothing when there is no storage or what is kept can't be read. */
export function loadAdded(store: Storage | null = storage()): AddedModel[] {
  try {
    const all: unknown = JSON.parse(store?.getItem(ADDED_KEY) ?? '[]')
    return Array.isArray(all) ? all.map(entry).filter((e): e is AddedModel => e !== null) : []
  } catch {
    return []
  }
}

function save(models: AddedModel[], store: Storage | null): AddedModel[] {
  try { store?.setItem(ADDED_KEY, JSON.stringify(models)) } catch { /* full or refused: kept for this window only */ }
  return models
}

/** Remembers `model`, in place of an earlier entry for the same reference and place; the list as it now is. */
export function addModel(model: AddedModel, store: Storage | null = storage()): AddedModel[] {
  const others = loadAdded(store).filter(m => !(m.ref === model.ref && m.server === model.server))
  return save([model, ...others], store)
}

/** Forgets the reference added for that place; the list as it now is. */
export function removeAdded(ref: string, server: string | null, store: Storage | null = storage()): AddedModel[] {
  return save(loadAdded(store).filter(m => !(m.ref === ref && m.server === server)), store)
}
