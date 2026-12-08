import { UNKNOWN_KIND, emptyWords, searchWords } from './modelSearch'

export { UNKNOWN_KIND }

/** A segment of the Models window's filter row: All, one kind of model, or Tools (the models that call tools, of any kind). */
export type Segment = 'all' | 'chat' | 'tools' | 'vision' | 'image' | 'video' | 'audio' | 'embedding' | 'rerank'

export const ALL: Segment = 'all'

/**
 * The kinds of model each segment holds, as the server's models (api Kind) and the catalogue's sets name them. Audio holds
 * what makes, splits or hears sound: songs, speech, stems and transcription. Chat also holds a model of unknown kind (one added by
 * reference whose lookup couldn't tell, UNKNOWN_KIND). Tools holds no kind: it holds the models of any kind whose capabilities include "tools"
 * (fornax-studio#138), which Fornax4j's catalogue and a server's listing say.
 */
const SEGMENTS: readonly { value: Exclude<Segment, 'all'>; label: string; kinds: readonly string[] }[] = [
  { value: 'chat', label: 'Chat', kinds: ['chat', UNKNOWN_KIND] },
  { value: 'tools', label: 'Tools', kinds: [] },
  { value: 'vision', label: 'Vision', kinds: ['vision'] },
  { value: 'image', label: 'Image', kinds: ['image'] },
  { value: 'video', label: 'Video', kinds: ['video'] },
  { value: 'audio', label: 'Audio', kinds: ['song', 'speech', 'stems', 'transcription'] },
  { value: 'embedding', label: 'Embedding', kinds: ['embedding'] },
  { value: 'rerank', label: 'Rerank', kinds: ['rerank'] },
]

/** What a segment sorts a model or set by: its kind, and what it does (absent from an older backend, and for one added by reference). */
export interface Sorted {
  kind: string
  capabilities?: readonly string[]
}

/** The capability that puts a model in Tools. */
const TOOLS = 'tools'

/** Whether a model is in the segment: every model is in All, one that calls tools is in Tools, and the rest by kind. */
export const inSegment = (segment: Segment, { kind, capabilities }: Sorted): boolean =>
  segment === ALL
  || (segment === 'tools' ? (capabilities?.includes(TOOLS) ?? false) : (SEGMENTS.find(s => s.value === segment)?.kinds.includes(kind) ?? false))

/** A segment as the row draws it: its words, and while searching how many of the matches it holds. */
export interface SegmentShown {
  value: Segment
  label: string
  /** The matches in it, while something is typed; else null. */
  count: number | null
}

/**
 * The row's segments: All, then each there is a model in among `models` (every model in both lists, matching or not), in
 * their order. With `matched` (the models the search matches), each says how many it holds.
 */
export function segmentsShown(models: readonly Sorted[], matched: readonly Sorted[] | null): SegmentShown[] {
  const count = (segment: Segment) => (matched ? matched.filter(m => inSegment(segment, m)).length : null)
  const present = SEGMENTS.filter(s => models.some(m => inSegment(s.value, m)))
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

/** What a list narrowed to Tools says when none of its rows call tools: Tools is not a kind, so NONE_OF_KIND would be wrong. */
export const NONE_CALL_TOOLS = 'No models here call tools.'

/**
 * What a list says when it shows none, of `all` rows, `ofKind` of them in `segment`: with none at all, `otherwise`;
 * with none in the segment, so; else the search left none.
 */
export const emptyIn = (all: number, ofKind: number, otherwise: string, segment: Segment): string =>
  all && !ofKind ? (segment === 'tools' ? NONE_CALL_TOOLS : NONE_OF_KIND) : emptyWords(all, otherwise)
