/**
 * A model's anatomy (fornax-studio#290): its parts, what feeds what, and how the plate lays them out. The document is the
 * backend's GET /api/models/anatomy (fornax4j#899), which owns the pipeline; Studio only places it.
 */

import { bytes } from './format'

export interface AnatomyEnd {
  readonly id: string
  readonly label: string
}

/** A part's facts from its header; every key may be missing. Numbers are raw. */
export interface AnatomyFacts {
  readonly architecture?: string
  readonly parameters?: number
  readonly layers?: number
  readonly width?: number
  readonly contextLength?: number
  readonly quantization?: string
  readonly tokenizer?: string
  readonly vocabSize?: number
}

/** One file a fine-tune's part could be taken from, in a plan (#890 b). */
export interface AnatomyChoice {
  /** The name a plan takes back to choose it (`variant`). */
  readonly variant?: string | null
  readonly repo: string
  readonly file: string
  readonly precision: string | null
  readonly sizeBytes: number | null
  readonly fits: boolean
  /** Why it doesn't fit, or null. */
  readonly why: string | null
}

export interface AnatomyPart {
  /** The catalogue's role for the part, unique in the model. */
  readonly id: string
  readonly role: string
  readonly label: string
  readonly about: string | null
  /** The file in its repo; null in a plan for a role with several files and none chosen yet. */
  readonly file: string | null
  readonly repo: string
  readonly revision?: string | null
  /** For a fine-tune: its own part, or the base set's; null otherwise. */
  readonly from: 'base' | 'fine-tune' | null
  readonly onDisk: 'yes' | 'partly' | 'no'
  readonly precision: string | null
  readonly sizeBytes: number | null
  readonly memoryBytes: number | null
  readonly facts: AnatomyFacts
  /** For a supporting file (a tokenizer, a config, extra weights): the part it belongs to, whose note lists it. */
  readonly of?: string | null
  /** In a plan only. */
  readonly choices?: readonly AnatomyChoice[]
  readonly chosen?: string | null
}

export interface AnatomyEdge {
  readonly from: string
  readonly to: string
  readonly label?: string | null
}

export interface Anatomy {
  readonly id: string
  readonly name: string
  readonly kind: string
  readonly form: 'set' | 'single'
  readonly engine: string
  readonly base: { readonly set: string; readonly repo: string } | null
  readonly loaded: { readonly state: 'loaded' | 'loading' | 'unloaded'; readonly memoryBytes: number | null; readonly device: string | null }
  readonly inputs: readonly AnatomyEnd[]
  readonly outputs: readonly AnatomyEnd[]
  readonly parts: readonly AnatomyPart[]
  readonly edges: readonly AnatomyEdge[]
  /** In a plan only: why it can't be pulled as asked, with nothing downloaded. */
  readonly refusal?: { readonly reason: string; readonly message: string } | null
  /** In a plan only: what to send to pull it as planned, null while it is refused. */
  readonly reference?: string | null
  readonly keep?: readonly string[] | null
  /** In a plan only: the fine-tune's licence as its card states it, and whether its repo is gated. */
  readonly license?: string | null
  readonly gated?: boolean
}

// ---- layout ----

export interface Box { readonly x: number; readonly y: number; readonly w: number; readonly h: number }
export interface Point { readonly x: number; readonly y: number }

/** Where a part sits: its box, its row and column, and where its note goes. */
export interface PlacedPart {
  readonly part: AnatomyPart
  readonly box: Box
  readonly row: number
  readonly col: number
  readonly note: { readonly band: 'above' | 'below'; readonly x: number; readonly width: number; readonly align: 'start' | 'end'; readonly anchor: Point; readonly dot: Point }
}

export interface PlacedEnd {
  readonly end: AnatomyEnd
  readonly kind: 'input' | 'output'
  /** The ring's centre; the label sits beyond it, away from the part. */
  readonly at: Point
  readonly side: 'left' | 'right'
}

export interface PlacedFlow {
  readonly from: Point
  readonly to: Point
  readonly label: string | null
  readonly labelAt: Point
}

export interface Plate {
  readonly width: number
  readonly height: number
  readonly parts: readonly PlacedPart[]
  readonly ends: readonly PlacedEnd[]
  readonly flows: readonly PlacedFlow[]
  /** The bands' edges the notes hang from (above) or sit on (below). */
  readonly bands: { readonly aboveBottom: number; readonly belowTop: number }
}

/** The plate's measures, in CSS pixels; text never scales, so only the room between the parts changes with the width. */
export const PLATE = {
  columns: 3,
  gutter: 112,
  noteBand: 104,
  rowGap: 112,
  boxWidth: 210,
  boxHeight: 96,
  endGap: 40,
  /** A choice's row in a plan's note: its label and its file. */
  choiceHeight: 54,
  /** The notes are drawn, in their bands. */
  notes: true,
} as const

/** A plate's measures: the window's (PLATE), or the small plate's in a model's detail (PLATE_SMALL). */
export type PlateMeasures = { readonly [K in keyof typeof PLATE]: K extends 'notes' ? boolean : number }

/**
 * The small plate in a model's detail (fornax-studio#294): the parts and their flows with each part's name, no notes, at a
 * panel's width. One column, the flow going down, and two from SMALL_TWO_COLUMNS px; room either side for the ends' words.
 */
export const PLATE_SMALL: PlateMeasures = { columns: 1, gutter: 96, noteBand: 16, rowGap: 32, boxWidth: 180, boxHeight: 48, endGap: 12, choiceHeight: 0, notes: false }

/** The width from which the small plate lays its parts out in two columns. */
export const SMALL_TWO_COLUMNS = 480

/** The narrowest the small plate is laid out: a narrower panel shows it scaled down, as its words would not fit beside it. */
export const SMALL_LEAST = 320

/** The small plate's measures for a width. */
export const smallMeasures = (width: number): PlateMeasures => ({ ...PLATE_SMALL, columns: width >= SMALL_TWO_COLUMNS ? 2 : 1 })

/** How wide an end's words may be on the small plate, from its ring to the plate's edge: they wrap to fit. */
export const endRoom = (e: Pick<PlacedEnd, 'at' | 'kind'>, width: number): number => (e.kind === 'input' ? e.at.x : width - e.at.x) - 12

/**
 * The parts in the order the data flows, longest chain first: from an input through the parts to an output, the chain
 * with the most parts, ties to the edge listed first. The plate lays this spine along its rows; every other part hangs off
 * the part that feeds it.
 */
export function spine(a: Pick<Anatomy, 'parts' | 'edges'>): AnatomyPart[] {
  const byId = new Map(a.parts.map(p => [p.id, p]))
  const next = (id: string) => a.edges.filter(e => e.from === id && byId.has(e.to)).map(e => e.to)
  const fed = new Set(a.edges.filter(e => byId.has(e.from)).map(e => e.to))
  const longest = new Map<string, string[]>()
  const chain = (id: string, seen: ReadonlySet<string>): string[] => {
    const known = longest.get(id)
    if (known) return known
    const tails = next(id).filter(n => !seen.has(n)).map(n => chain(n, new Set([...seen, id])))
    const best = tails.reduce<string[]>((b, t) => (t.length > b.length ? t : b), [])
    const result = [id, ...best]
    longest.set(id, result)
    return result
  }
  const heads = a.parts.filter(p => !fed.has(p.id))
  const chains = (heads.length ? heads : a.parts.slice(0, 1)).map(p => chain(p.id, new Set()))
  const best = chains.reduce<string[]>((b, c) => (c.length > b.length ? c : b), [])
  return best.flatMap(id => byId.get(id) ?? [])
}

/** The spine's cells, snaking: left to right on the first row, right to left on the next, so it turns down at the edge. */
const snake = (i: number, cols: number) => {
  const row = Math.floor(i / cols)
  const along = i % cols
  return { row, col: row % 2 === 0 ? along : cols - 1 - along }
}

/** Each part's cell: the spine snaking, then each other part under the one that feeds it, or the nearest free cell. */
export function cells(a: Pick<Anatomy, 'parts' | 'edges'>, cols: number): Map<string, { row: number; col: number }> {
  const main = spine(a)
  const placed = new Map(main.map((p, i) => [p.id, snake(i, cols)]))
  const taken = (row: number, col: number) => [...placed.values()].some(c => c.row === row && c.col === col)
  for (const p of a.parts.filter(q => !placed.has(q.id))) {
    const feeder = a.edges.map(e => (e.to === p.id ? placed.get(e.from) : undefined)).find(c => c !== undefined) ?? { row: -1, col: 0 }
    const rows = Array.from({ length: a.parts.length + 1 }, (_, k) => feeder.row + 1 + k)
    const order = Array.from({ length: cols }, (_, k) => k).sort((x, y) => Math.abs(x - feeder.col) - Math.abs(y - feeder.col) || x - y)
    const cell = rows.flatMap(row => order.map(col => ({ row, col }))).find(c => !taken(c.row, c.col))
    if (cell) placed.set(p.id, cell)
  }
  return placed
}

/** The point on a box's edge facing another point, at the middle of that edge. */
export function edgeToward(b: Box, toward: Point): Point {
  const cx = b.x + b.w / 2
  const cy = b.y + b.h / 2
  const dx = toward.x - cx
  const dy = toward.y - cy
  if (Math.abs(dx) * b.h >= Math.abs(dy) * b.w) return { x: dx >= 0 ? b.x + b.w : b.x, y: cy }
  return { x: cx, y: dy >= 0 ? b.y + b.h : b.y }
}

/** Between a note and the one stacked under it in a column, and above the band's tallest note. */
export const NOTE_GAP = 16

/**
 * Lays a set's plate out for a width, with the notes' bands as tall as Desk's text scale makes their words: its parts'
 * boxes and notes, its inputs and outputs, and the flows between them. Given the notes' heights as drawn (`heights`, by
 * part id), the bands are made from them, so no note reaches over the header above the plate nor into the note under it
 * (fornax-studio#296); until they are drawn, from an estimate of their lines.
 */
export function layout(whole: Pick<Anatomy, 'parts' | 'edges' | 'inputs' | 'outputs'>, width: number, textScale = 1, m: PlateMeasures = PLATE,
  heights?: ReadonlyMap<string, number>): Plate {
  const a = { ...whole, parts: drawn(whole) }
  const place = cells(a, Math.min(m.columns, Math.max(1, spine(a).length)))
  // a band is as tall as its tallest note: a plan's notes carry their choices, a row each and one for the base set's
  const tallest = (above: boolean) => Math.max(0, ...a.parts.filter(p => (place.get(p.id)?.row === 0) === above).map(p => (p.choices?.length ? p.choices.length + 1 : 0)))
  const bandOf = (above: boolean) => Math.round((m.noteBand + m.choiceHeight * tallest(above)) * textScale)
  const drawnHeight = (id: string) => heights?.get(id) ?? 0
  // a note above hangs from the band's foot, 24 over its box, so the band is the tallest note's height and that
  const band = heights
    ? Math.max(Math.round(m.noteBand * textScale), NOTE_GAP + 24 + Math.max(0, ...a.parts.filter(p => place.get(p.id)?.row === 0).map(p => drawnHeight(p.id))))
    : bandOf(true)
  const cols = Math.max(1, ...[...place.values()].map(c => c.col + 1))
  const rows = Math.max(1, ...[...place.values()].map(c => c.row + 1))
  const colWidth = (width - 2 * m.gutter) / cols
  const boxW = Math.min(m.boxWidth, colWidth - 2 * m.endGap)
  const rowTop = (row: number) => band + row * (m.boxHeight + m.rowGap)
  const belowTop = rowTop(rows - 1) + m.boxHeight + 72
  // the notes below share one band, so where two rows below the first have a part in one column, theirs stack in it
  const slotHeight = bandOf(false)
  const over = (c: { row: number; col: number }) => [...place.entries()].filter(([, o]) => o.col === c.col && o.row > 0 && o.row < c.row)
  // drawn, a note below sits under those above it in its column; else each takes an estimated slot
  const slotTop = (c: { row: number; col: number }) =>
    heights ? over(c).reduce((sum, [id]) => sum + drawnHeight(id) + NOTE_GAP, 0) : over(c).length * slotHeight
  const below = [...place.entries()].filter(([, c]) => c.row > 0)
  const belowHeight = heights ? Math.max(0, ...below.map(([id, c]) => slotTop(c) + drawnHeight(id))) : Math.max(1, ...below.map(([, c]) => over(c).length + 1)) * slotHeight
  const parts = a.parts.flatMap(part => {
    const c = place.get(part.id)
    if (!c) return []
    const box = { x: m.gutter + colWidth * (c.col + 0.5) - boxW / 2, y: rowTop(c.row), w: boxW, h: m.boxHeight }
    return [{ part, box, row: c.row, col: c.col, note: noteOf(box, c, cols, colWidth, width, band - 24, belowTop + slotTop(c), m.gutter) }]
  })
  const boxes = new Map(parts.map(p => [p.part.id, p.box]))
  const ends = endsOf(a, boxes, m.endGap)
  const at = new Map<string, Box>([...boxes, ...ends.map(e => [e.end.id, { x: e.at.x, y: e.at.y, w: 0, h: 0 }] as const)])
  const flows = a.edges.flatMap(e => flowOf(e, at.get(e.from), at.get(e.to)))
  // with no row below the first there are no notes below, nor on a small plate: it ends under its lowest box or end
  const lowest = Math.max(...parts.map(p => p.box.y + p.box.h), ...ends.map(e => e.at.y + 24))
  const height = rows > 1 && m.notes ? belowTop + belowHeight : lowest + m.endGap
  return { width, height, parts, ends, flows, bands: { aboveBottom: band - 24, belowTop } }
}

/**
 * A part's note: on the first row above it, otherwise below the last (at `belowTop`, its place in its column's stack there);
 * in its column, the last column's set flush right. A below note's top is its anchor's y.
 */
function noteOf(box: Box, c: { row: number; col: number }, cols: number, colWidth: number, width: number, aboveBottom: number, belowTop: number, gutter: number): PlacedPart['note'] {
  const band = c.row === 0 ? 'above' : 'below'
  const last = cols > 1 && c.col === cols - 1
  const left = c.col === 0 ? 16 : gutter + colWidth * c.col + 8
  const right = last ? width - 16 : gutter + colWidth * (c.col + 1) - 8
  const noteWidth = right - left
  const dot = { x: box.x + box.w * (last ? 0.8 : 0.2), y: band === 'above' ? box.y : box.y + box.h }
  const anchor = { x: last ? right : left, y: band === 'above' ? aboveBottom : belowTop }
  return { band, x: left, width: noteWidth, align: last ? 'end' : 'start', anchor, dot }
}

/** How far apart two ends beside one part sit. */
const END_STEP = 28

/**
 * Where a set's inputs and outputs go, so that none sits on a flow or on another end (fornax-studio#290, from the real
 * catalogue: every vision set's prompt feeds its second part, Florence-2's decoder makes two outputs).
 *
 * An input sits on the left of the parts it feeds, level with the middle of those in the leftmost column it feeds, where
 * nothing else arrives from the left; where something does (another part beside it on its row), it sits under the part,
 * or over it where a part sits under. Ends beside one part are spread a step apart. An output sits on the right of the
 * part that makes it where that is clear, else under it; two of one part's are spread a step apart.
 */
function endsOf(a: Pick<Anatomy, 'edges' | 'inputs' | 'outputs'>, boxes: ReadonlyMap<string, Box>, endGap: number): PlacedEnd[] {
  const all = [...boxes.values()]
  const besideLeft = (b: Box) => all.some(o => o !== b && Math.abs(o.y - b.y) < b.h && o.x + o.w <= b.x)
  const under = (b: Box) => all.some(o => o !== b && Math.abs(o.x - b.x) < b.w && o.y >= b.y + b.h)
  const spread = (i: number, n: number) => i * END_STEP - ((n - 1) * END_STEP) / 2
  const fed = a.inputs.flatMap(end => {
    const targets = a.edges.flatMap(e => (e.from === end.id ? [boxes.get(e.to)] : [])).filter((b): b is Box => b !== undefined)
    if (targets.length === 0) return []
    const left = Math.min(...targets.map(t => t.x))
    const column = targets.filter(t => t.x === left)
    const lead = column[0]
    if (!lead) return []
    const how: 'left' | 'under' | 'over' = !besideLeft(lead) ? 'left' : under(lead) ? 'over' : 'under'
    return [{ end, lead, column, how }]
  })
  const inputs = fed.map(({ end, lead, column, how }) => {
    const mates = fed.filter(f => f.lead === lead && f.how === how)
    const at = mates.indexOf(fed.find(f => f.end === end) as (typeof fed)[number])
    const shift = spread(at, mates.length)
    if (how === 'left') {
      const middle = column.reduce((sum, t) => sum + t.y + t.h / 2, 0) / column.length
      return { end, kind: 'input' as const, at: { x: lead.x - endGap * 2, y: middle + shift }, side: 'left' as const }
    }
    const y = how === 'under' ? lead.y + lead.h + endGap : lead.y - endGap
    return { end, kind: 'input' as const, at: { x: lead.x + lead.w / 2 + shift * 4, y }, side: 'left' as const }
  })
  const made = a.outputs.flatMap(end => {
    const source = a.edges.map(e => (e.to === end.id ? boxes.get(e.from) : undefined)).find(b => b !== undefined)
    return source ? [{ end, source }] : []
  })
  const outputs = made.map(({ end, source }) => {
    const mates = made.filter(m => m.source === source)
    const shift = spread(mates.findIndex(m => m.end === end), mates.length)
    const right = { x: source.x + source.w + endGap, y: source.y + source.h / 2 }
    const blocked = all.some(b => b !== source && b.y < right.y && b.y + b.h > right.y && b.x > right.x && b.x < right.x + 140)
    const at = blocked ? { x: source.x + source.w / 2 + shift * 4, y: source.y + source.h + endGap } : { x: right.x, y: right.y + shift }
    return { end, kind: 'output' as const, at, side: 'right' as const }
  })
  return [...inputs, ...outputs]
}

/** A point `by` away from an end's ring centre, toward another point: where a flow meets the ring. */
function toward(b: Box, p: Point, by: number): Point {
  const d = Math.hypot(p.x - b.x, p.y - b.y) || 1
  return { x: b.x + ((p.x - b.x) / d) * by, y: b.y + ((p.y - b.y) / d) * by }
}

/** A flow from edge to edge of the two boxes (an end is a point), its words beside its middle. */
function flowOf(e: AnatomyEdge, from: Box | undefined, to: Box | undefined): PlacedFlow[] {
  if (!from || !to) return []
  const centre = (b: Box) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 })
  const start = from.w === 0 ? toward(from, centre(to), 6) : edgeToward(from, centre(to))
  const end = to.w === 0 ? toward(to, centre(from), 6) : edgeToward(to, centre(from))
  const vertical = Math.abs(end.x - start.x) < Math.abs(end.y - start.y)
  const mid = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 }
  const labelAt = vertical ? { x: mid.x + 10, y: mid.y + 4 } : { x: mid.x, y: mid.y - 10 }
  return [{ from: start, to: end, label: e.label ?? null, labelAt }]
}

/** The parts drawn as boxes: every part but a supporting file that belongs to one of them. */
export const drawn = (a: Pick<Anatomy, 'parts'>): AnatomyPart[] => {
  const ids = new Set(a.parts.map(p => p.id))
  return a.parts.filter(p => !p.of || !ids.has(p.of))
}

/** A part's supporting files, listed in its note. */
export const supporting = (a: Pick<Anatomy, 'parts'>, id: string): AnatomyPart[] => a.parts.filter(p => p.of === id)

/** A file's own name, without its folders. */
export const fileName = (file: string | null): string | null => file?.split('/').pop() ?? null

/** A part's supporting files as its note or legend names them (`With tokenizer.json, …`), or null where it has none. */
export const alsoWords = (also: readonly AnatomyPart[]): string | null =>
  also.length ? `With ${also.map(a => fileName(a.file) ?? a.label).join(', ')}` : null

// ---- a single file's study ----

export type Corner = 'top-left' | 'bottom-left' | 'top-right' | 'bottom-right'

/** On the small plate a single file's name sits this far under its stack, its centre: on the stack it would cover the short flows. */
export const SMALL_NAME_BELOW = 24

/** Where a single file's study sits for a width: the stack in the middle, its ends either side, room for its legend below. */
export function study(width: number, layers?: number, small = false) {
  // the small plate's stack is narrower and its flows short, so its ends' words fit beside it at a panel's width
  const w = small ? Math.min(160, Math.max(64, width / 5)) : Math.min(240, Math.max(140, width / 5))
  const h = Math.max(1, layers ?? 12) * leafOf(layers, small) + 12
  const x = (width - w - STACK_DEPTH) / 2
  const y = small ? 16 : 24
  const reach = small ? 36 : Math.min(160, x / 2)
  const inAt = x - reach / 1.5
  const outAt = x + w + STACK_DEPTH + reach / 1.5
  // the small plate has no legend under it, nor facts beside it (fornax-studio#294); inRoom and outRoom are how wide the
  // input's and output's words may be, from their ring to the plate's edge
  return { x, y, w, h, right: x + w + STACK_DEPTH, mid: y + h / 2, inAt, outAt, reach, height: y + h + (small ? SMALL_NAME_BELOW + 20 : 112), inRoom: inAt - 18, outRoom: width - outAt - 12 }
}

/** A fact's leader: from a dot on the stack's corner out to where its words sit, past the ends. */
export function corner(s: ReturnType<typeof study>, at: Corner) {
  const top = at.startsWith('top')
  const left = at.endsWith('left')
  const dot = { x: left ? s.x + 2 : s.right - 2, y: top ? s.y + 14 : s.y + s.h - 12 }
  const anchor = { x: left ? s.x - s.reach - 24 : s.right + s.reach + 24, y: top ? Math.max(12, s.y) : s.y + s.h - 4 }
  return { dot, anchor }
}

/** The tokenizer as a person reads it: GGUF's `gpt2` is byte-pair encoding. */
export const tokenizerWords = (f: AnatomyFacts): string | null => {
  const name = f.tokenizer === 'gpt2' ? 'BPE' : f.tokenizer === 'llama' ? 'SentencePiece' : f.tokenizer
  return [name, f.vocabSize ? `${f.vocabSize.toLocaleString('en')} tokens` : null].filter(Boolean).join(', ') || null
}

export const STACK_DEPTH = 26
/**
 * Each leaf's thickness: thinner the more layers, so a deep model's stack still fits the window. The small plate's has no
 * floor, so its stack is never taller than 128 px however deep the model (fornax-studio#294).
 */
export const leafOf = (layers?: number, small = false) =>
  small ? Math.min(5, 128 / Math.max(1, layers ?? 12)) : Math.max(3, Math.min(9, 320 / Math.max(1, layers ?? 12)))

// ---- words ----

/** A count as the notes say it: 22.0B, 4.0B, 350M, or as it is under a million. */
export function count(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)}B`
  if (n >= 1e6) return `${Math.round(n / 1e6)}M`
  return n.toLocaleString('en')
}

/** What the header line says: its kind and form (the parts drawn, a supporting file being its part's), where it came from, and its engine. */
export function subtitle(a: Pick<Anatomy, 'kind' | 'form' | 'parts' | 'base' | 'engine'>): string {
  const what = `${/^[aeiou]/i.test(a.kind) ? 'An' : 'A'} ${a.kind} model`
  const shape = a.form === 'single' ? 'in one file' : `in ${drawn(a).length} parts`
  const origin = a.base ? ` · a fine-tune of ${a.base.set}` : ''
  return `${what} ${shape}${origin} · ${a.engine}`
}

const ORIGIN: Record<string, string> = { base: 'from the base set', 'fine-tune': 'from the fine-tune' }

/** A part's origin as its note says it, or null for a plain set's. */
export const originWords = (p: Pick<AnatomyPart, 'from'>): string | null => (p.from ? ORIGIN[p.from] ?? null : null)

/** Whether its file is here, as its note says it when it isn't all here. */
export const onDiskWords = (p: Pick<AnatomyPart, 'onDisk'>): string | null =>
  p.onDisk === 'yes' ? null : p.onDisk === 'partly' ? 'partly downloaded' : 'not downloaded'

/** A part's note, line by line: what it does, its file's name, its figures, then where it came from and whether it is here. */
export function noteWords(part: AnatomyPart): { about: string | null; file: string | null; figures: string; origin: string | null; disk: string | null } {
  const figures = [part.precision, part.sizeBytes != null ? bytes(part.sizeBytes) : null, part.memoryBytes != null ? `${bytes(part.memoryBytes)} in memory` : null]
    .filter(Boolean).join(' · ')
  return { about: part.about, file: fileName(part.file), figures, origin: originWords(part), disk: onDiskWords(part) }
}

/** What a part's box says under its label: its architecture and size, where the header says them. */
export const modelWords = (p: AnatomyPart): string | null => {
  const { architecture, parameters } = p.facts
  if (!architecture && !parameters) return null
  return [architecture, parameters ? `${count(parameters)} parameters` : null].filter(Boolean).join(' · ')
}

/** What a single file's specimen says under its label. */
export const layerWords = (p: AnatomyPart): string => [p.facts.architecture, p.facts.layers ? `${p.facts.layers} layers` : null].filter(Boolean).join(' · ')

/** A single file's facts at its corners, those the header gives. */
export function studyFacts(f: AnatomyFacts): { term: string; words: string; corner: Corner }[] {
  const all: { term: string; value: (string | null | undefined)[]; corner: Corner }[] = [
    { term: 'Architecture', value: [f.architecture, f.parameters ? `${count(f.parameters)} parameters` : null], corner: 'top-left' },
    { term: 'Layers', value: [f.layers ? `${f.layers} deep` : null, f.width ? `${f.width.toLocaleString('en')} wide` : null], corner: 'bottom-left' },
    { term: 'Context', value: [f.contextLength ? `${f.contextLength.toLocaleString('en')} tokens` : null], corner: 'top-right' },
    { term: 'Tokenizer', value: [tokenizerWords(f)], corner: 'bottom-right' },
  ]
  return all.map(x => ({ term: x.term, words: x.value.filter(Boolean).join(' · '), corner: x.corner })).filter(x => x.words)
}

/**
 * The legend under a single file's study: what it does, where its file is, its quantization, size and whether it is here,
 * and its supporting files (a split GGUF's later files, a tokenizer), which have no box of their own to be named in.
 */
export function legendWords(part: AnatomyPart, also: readonly AnatomyPart[] = []): { about: string | null; file: string; figures: string; also: string | null } {
  return {
    also: alsoWords(also),
    about: part.about,
    file: `${part.repo}${part.file ? ` / ${part.file}` : ''}`,
    figures: [part.facts.quantization ?? part.precision, part.sizeBytes != null ? bytes(part.sizeBytes) : null, onDiskWords(part) ?? 'on disk'].filter(Boolean).join(' · '),
  }
}

/** For a screen reader: what feeds the part and what it feeds, with the flows' words. */
export function flowWords(a: Pick<Anatomy, 'edges' | 'parts' | 'inputs' | 'outputs'>, id: string): string {
  const names = new Map([...a.inputs, ...a.outputs, ...a.parts].map(n => [n.id, n.label]))
  const words = (e: AnatomyEdge, other: string) => `${names.get(other) ?? other}${e.label ? ` (${e.label})` : ''}`
  const takes = a.edges.filter(e => e.to === id).map(e => words(e, e.from))
  const gives = a.edges.filter(e => e.from === id).map(e => words(e, e.to))
  return [takes.length ? `Takes from ${takes.join(', ')}.` : '', gives.length ? `Gives to ${gives.join(', ')}.` : ''].filter(Boolean).join(' ')
}
