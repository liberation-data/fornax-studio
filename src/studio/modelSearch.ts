import type { CatalogueSet, Model } from './api'

/** What a model is searched by: its name, engine, kind, repos and licence. */
export interface Searchable {
  name: string
  engine: string
  kind: string
  parts: readonly { repo: string }[]
  license: string | null
  /** What it does, which the search doesn't match on but the Tools segment sorts by; absent for one added by reference. */
  capabilities?: readonly string[]
}

/**
 * The kind of a model added by reference ("Added by you"): Studio is told none for one (an AddedModel, and the lookup it
 * comes from, carry no kind and no pooling type), so it is unknown, and an unknown kind is listed under Chat (modelKinds).
 * It is Studio's word, not the model's, so the search doesn't match on it.
 */
export const UNKNOWN_KIND = 'unknown'

/** A model in the cache, as the search sees it. */
export const cachedSearchable = (m: Model): Searchable => m

/** A set in the catalogue, as the search sees it: its title is its name. */
export const catalogueSearchable = (s: CatalogueSet): Searchable => ({ ...s, name: s.title })

/** The words typed, lower case: what each must match. */
export const searchWords = (query: string): string[] => query.toLowerCase().split(/\s+/).filter(Boolean)

/** Whether every word typed is in the model's name, engine, known kind, a repo or its licence, case aside. Nothing typed matches all. */
export function matches(query: string, m: Searchable): boolean {
  const fields = [m.name, m.engine, m.kind === UNKNOWN_KIND ? '' : m.kind, m.license ?? '', ...m.parts.map(p => p.repo)].map(f => f.toLowerCase())
  return searchWords(query).every(word => fields.some(f => f.includes(word)))
}

/** The rows that match, in the order they came. */
export const matching = <T>(rows: readonly T[], query: string, searchable: (row: T) => Searchable): T[] =>
  rows.filter(r => matches(query, searchable(r)))

/** The search as it is said: the query trimmed, with its quotes. */
const quoted = (query: string): string => `'${query.trim()}'`

/** What the window says when the search leaves no model in either list. */
export const noneMatch = (query: string): string => `No models match ${quoted(query)}.`

/** What a list says when the search leaves none of its rows: the search itself is said above, once. */
export const NONE_HERE = 'None of these match the search.'

/** What a list of `all` rows says when it shows none: with rows to search, the search left none; with none, `otherwise`. */
export const emptyWords = (all: number, otherwise: string): string => all ? NONE_HERE : otherwise

/** What a screen reader is told as the search changes: how many match, in each list. Nothing while nothing is typed, or
 * while neither list has a match and one is still being read. */
export function resultWords(query: string, offered: number | null, cached: number | null): string {
  if (!searchWords(query).length) return ''
  const total = (offered ?? 0) + (cached ?? 0)
  // Before both lists are read, none so far isn't none.
  if (total === 0) return offered == null || cached == null ? '' : noneMatch(query)
  const many = total === 1 ? '1 model matches' : `${total} models match`
  return `${many} ${quoted(query)}: ${offered ?? 0} to get, ${cached ?? 0} in the cache.`
}

/** Esc in a search field with something in it empties it, and goes no further; an Esc that cancels an input method's
 * composition is the input method's. Returns whether it did. */
export function clearOnEscape(
  event: { key: string; nativeEvent?: { isComposing?: boolean }; preventDefault(): void; stopPropagation(): void },
  query: string,
  clear: () => void,
): boolean {
  if (event.key !== 'Escape' || query === '' || event.nativeEvent?.isComposing) return false
  event.preventDefault()
  event.stopPropagation()
  clear()
  return true
}

/** Hands `take` only the last value given, once `ms` pass with no other: so a live region speaks when typing pauses, not on
 * each key. The returned function's `cancel` drops a value still waiting. */
export function settling<T>(ms: number, take: (value: T) => void): ((value: T) => void) & { cancel(): void } {
  let timer: ReturnType<typeof setTimeout> | undefined
  const cancel = () => clearTimeout(timer)
  return Object.assign((value: T) => {
    cancel()
    timer = setTimeout(() => take(value), ms)
  }, { cancel })
}
