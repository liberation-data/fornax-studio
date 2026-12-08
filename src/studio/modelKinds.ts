import { UNKNOWN_KIND, emptyWords, searchWords } from './modelSearch'

export { UNKNOWN_KIND }

/** A segment of the Models window's filter row: All, or one kind of model. */
export type Segment = 'all' | 'chat' | 'vision' | 'image' | 'video' | 'audio' | 'embedding' | 'rerank'

export const ALL: Segment = 'all'

/**
 * The kinds of model each segment holds, as the server's models (api Kind) and the catalogue's sets name them. Audio holds
 * what makes, splits or hears sound: songs, speech, stems and transcription. Chat also holds a model of unknown kind (one added by
 * reference, UNKNOWN_KIND). No Tools segment: Studio has no flag for which models call tools,
 * so it would only repeat Chat; a tool-calling trait from Fornax4j's catalogue can bring one.
 */
const SEGMENTS: readonly { value: Exclude<Segment, 'all'>; label: string; kinds: readonly string[] }[] = [
  { value: 'chat', label: 'Chat', kinds: ['chat', UNKNOWN_KIND] },
  { value: 'vision', label: 'Vision', kinds: ['vision'] },
  { value: 'image', label: 'Image', kinds: ['image'] },
  { value: 'video', label: 'Video', kinds: ['video'] },
  { value: 'audio', label: 'Audio', kinds: ['song', 'speech', 'stems', 'transcription'] },
  { value: 'embedding', label: 'Embedding', kinds: ['embedding'] },
  { value: 'rerank', label: 'Rerank', kinds: ['rerank'] },
]

/** Whether a model of this kind is in the segment: every kind is in All. */
export const inSegment = (segment: Segment, kind: string): boolean =>
  segment === ALL || (SEGMENTS.find(s => s.value === segment)?.kinds.includes(kind) ?? false)

/** A segment as the row draws it: its words, and while searching how many of the matches it holds. */
export interface SegmentShown {
  value: Segment
  label: string
  /** The matches in it, while something is typed; else null. */
  count: number | null
}

/**
 * The row's segments: All, then each kind there is a model of in `kinds` (every model in both lists, matching or not), in
 * their order. With `matched` (the kinds of the models the search matches, one per model), each says how many it holds.
 */
export function segmentsShown(kinds: readonly string[], matched: readonly string[] | null): SegmentShown[] {
  const count = (segment: Segment) => (matched ? matched.filter(k => inSegment(segment, k)).length : null)
  const present = SEGMENTS.filter(s => kinds.some(k => s.kinds.includes(k)))
  return [{ value: ALL, label: 'All', count: count(ALL) }, ...present.map(s => ({ value: s.value, label: s.label, count: count(s.value) }))]
}

/** A segment's words: its name, with its count while searching ("Chat (10)"). */
export const segmentLabel = (s: SegmentShown): string => (s.count == null ? s.label : `${s.label} (${s.count})`)

/** What a screen reader says for a segment: its label's words first, then the count in words ("Chat, 6 matches"). */
export const segmentAccessibleLabel = (s: SegmentShown): string =>
  s.count == null ? s.label : `${s.label}, ${s.count} ${s.count === 1 ? 'match' : 'matches'}`

/** The segment the lists are narrowed to: the one chosen while the row has it, else All (its last model went). */
export const segmentIn = (chosen: Segment, shown: readonly SegmentShown[]): Segment =>
  shown.some(s => s.value === chosen) ? chosen : ALL

/** The segment once `next` is typed over `previous`: starting a search searches every kind; more typing keeps the one chosen. */
export const segmentOnTyping = (previous: string, next: string, chosen: Segment): Segment =>
  !searchWords(previous).length && searchWords(next).length ? ALL : chosen

/** What a list narrowed to a segment says when none of its rows are of that kind. */
export const NONE_OF_KIND = 'No models of this kind here.'

/**
 * What a list says when it shows none, of `all` rows, `ofKind` of them in the segment chosen: with none at all, `otherwise`;
 * with none of the kind, so; else the search left none.
 */
export const emptyIn = (all: number, ofKind: number, otherwise: string): string =>
  all && !ofKind ? NONE_OF_KIND : emptyWords(all, otherwise)
