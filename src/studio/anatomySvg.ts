/**
 * The Anatomy plate as one standalone SVG, drawn without a browser (fornax4j#901): the docs show each catalogue model's
 * plate, drawn by this renderer from the same anatomy document and the same layout as the window (anatomyLayout.ts), in light
 * or dark. Text can't be measured without a browser, so notes wrap by an estimate of their width, a little generously.
 */
import type { Anatomy, AnatomyPart, Box, Plate } from './anatomyLayout'
import { STACK_DEPTH, alsoWords, corner, drawn, flowWords, layerWords, layout, leafOf, legendWords, modelWords, noteWords, study, studyFacts, subtitle, supporting } from './anatomyLayout'

/** The colours a plate is drawn in: Studio's Fornax palette, as its tokens resolve in light and in dark. */
export interface PlateColours {
  readonly page: string
  readonly ink: string
  readonly muted: string
  readonly surface: string
  readonly accent: string
}

export const SCHEMES: Readonly<Record<'light' | 'dark', PlateColours>> = {
  light: { page: '#fbf6f2', ink: '#2b1a13', muted: '#6e5247', surface: '#fffdfb', accent: '#b5460f' },
  dark: { page: '#281a12', ink: '#f7ece5', muted: '#c7ab9d', surface: '#22160f', accent: '#ff8a3d' },
}

const SANS = `system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`
const MONO = `ui-monospace, 'SF Mono', Menlo, Consolas, monospace`
const MARGIN = 32
const HEAD = 88
const LINE = 16

/** Text made safe for XML. */
export const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/**
 * Words broken into lines no wider than `width`, by an estimate of each character's width. A file name (mono) breaks after
 * a - _ . or /, as a name reads; a piece still too long breaks anywhere.
 */
export function wrap(text: string, width: number, size: number, mono = false): string[] {
  const per = size * (mono ? 0.62 : 0.56)
  const most = Math.max(4, Math.floor(width / per))
  const glue = mono ? '' : ' '
  const words = mono ? text.split(/(?<=[-_./])/) : text.split(' ')
  const pieces = words.flatMap(w => (w.length <= most ? [w] : w.match(new RegExp(`.{1,${most}}`, 'g')) ?? [w]))
  return pieces.reduce<string[]>((lines, w) => {
    const last = lines.at(-1)
    return last !== undefined && last.length + glue.length + w.length <= most ? [...lines.slice(0, -1), `${last}${glue}${w}`] : [...lines, w]
  }, [])
}

/** The text alternative for the plate: what the model is, then its parts in the order the data flows, each with what it does. */
export function altText(a: Anatomy): string {
  const parts = a.form === 'single' ? drawn(a).slice(0, 1) : layout(a, 1152).parts.map(p => p.part)
  const said = parts.map(p => {
    const what = a.form === 'single' ? layerWords(p) : modelWords(p)
    return `${p.label}${what ? ` (${what})` : ''}${p.about ? `: ${p.about}` : ''}`
  })
  return `${a.name}: ${subtitle(a).replace(/^A/, 'a')}. ${a.form === 'single' ? 'Its one part' : 'Its parts, in the order the data flows'}: ${said.join('; ')}.`
}

/** The plate as a standalone SVG document, `width` wide, in light or dark. */
export function anatomySvg(a: Anatomy, { scheme = 'light', width = 1216 }: { scheme?: 'light' | 'dark'; width?: number } = {}): string {
  const c = SCHEMES[scheme]
  const inner = width - 2 * MARGIN
  const body = a.form === 'single' ? singleBody(a, inner, c) : setBody(a, inner, c)
  const height = HEAD + body.height + MARGIN
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${Math.ceil(height)}" viewBox="0 0 ${width} ${Math.ceil(height)}" role="img" aria-labelledby="anatomy-title anatomy-desc" font-family="${SANS}">
<title id="anatomy-title">Anatomy of ${esc(a.name)}</title>
<desc id="anatomy-desc">${esc(altText(a))}</desc>
${defs(c)}
<rect width="100%" height="100%" fill="${c.page}"/>
<text x="${MARGIN}" y="44" font-size="18" font-weight="600" fill="${c.ink}">${esc(a.name)}</text>
<text x="${MARGIN}" y="66" font-size="13" fill="${c.muted}">${esc(subtitle(a))}</text>
<text x="${width - MARGIN}" y="44" font-size="16" font-style="italic" letter-spacing="0.6" fill="${c.ink}" fill-opacity="0.34" text-anchor="start" transform="translate(${2 * (width - MARGIN)} 0) scale(-1 1)" aria-hidden="true">anatomia del modello</text>
<g transform="translate(${MARGIN} ${HEAD})">
${body.svg}
</g>
</svg>
`
}

function defs(c: PlateColours): string {
  return `<defs>
<pattern id="hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(-35)"><line x1="0" y1="0" x2="0" y2="7" stroke="${c.ink}" stroke-opacity="0.16"/></pattern>
<pattern id="hatch-deep" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(-35)"><line x1="0" y1="0" x2="0" y2="4" stroke="${c.ink}" stroke-opacity="0.3"/><line x1="0" y1="2" x2="4" y2="2" stroke="${c.ink}" stroke-opacity="0.3"/></pattern>
<marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M1 1 L9 5 L1 9" fill="none" stroke="${c.ink}" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></marker>
</defs>`
}

/** A set: the flows and ends, each part's hatched box with its label on a plate of paper, and its note on a leader. */
function setBody(a: Anatomy, width: number, c: PlateColours): { svg: string; height: number } {
  const plate = layout(a, width)
  const flows = plate.flows.map(f => {
    const vertical = Math.abs(f.to.x - f.from.x) < Math.abs(f.to.y - f.from.y)
    const word = f.label
      ? `<text x="${f.labelAt.x}" y="${f.labelAt.y}" font-size="12" font-style="italic" fill="${c.muted}" stroke="${c.page}" stroke-width="4" stroke-linejoin="round" paint-order="stroke" text-anchor="${vertical ? 'start' : 'middle'}">${esc(f.label)}</text>`
      : ''
    return `<line x1="${f.from.x}" y1="${f.from.y}" x2="${f.to.x}" y2="${f.to.y}" stroke="${c.ink}" stroke-width="1.3" marker-end="url(#arrow)"/>${word}`
  })
  const ends = plate.ends.map(e => {
    const x = e.kind === 'input' ? e.at.x - 12 : e.at.x + 12
    return `<circle cx="${e.at.x}" cy="${e.at.y}" r="5" fill="${c.page}" stroke="${c.ink}" stroke-width="1.3"/><text x="${x}" y="${e.at.y + 4.5}" font-size="13" font-weight="600" fill="${c.ink}" text-anchor="${e.kind === 'input' ? 'end' : 'start'}">${esc(e.end.label)}</text>`
  })
  const parts = plate.parts.map((p, i) => partSvg(p.part, p.box, i, c) + noteSvg(a, p, plate.bands, c))
  return { svg: [...flows, ...ends, ...parts].join('\n'), height: plate.height }
}

function partSvg(part: AnatomyPart, b: Box, i: number, c: PlateColours): string {
  const what = modelWords(part)
  const plateW = Math.min(b.w - 24, Math.max(part.label.length * 14 * 0.6, (what?.length ?? 0) * 12 * 0.56) + 24)
  const cx = b.x + b.w / 2
  const cy = b.y + b.h / 2
  return `<clipPath id="part-${i}"><rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="8"/></clipPath>
<g clip-path="url(#part-${i})"><rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="${c.surface}"/><rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="url(#hatch)"/><rect x="${b.x}" y="${b.y + b.h - 14}" width="${b.w}" height="14" fill="url(#hatch-deep)"/></g>
<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="8" fill="none" stroke="${c.ink}" stroke-width="1.3"/>
<rect x="${cx - plateW / 2}" y="${cy - (what ? 22 : 14)}" width="${plateW}" height="${what ? 40 : 26}" rx="4" fill="${c.surface}"/>
<text x="${cx}" y="${what ? cy - 3 : cy + 5}" font-size="14" font-weight="600" fill="${c.ink}" text-anchor="middle">${esc(part.label)}</text>
${what ? `<text x="${cx}" y="${cy + 13}" font-size="12" fill="${c.muted}" text-anchor="middle">${esc(what)}</text>` : ''}`
}

/** A note's lines, set above its band's foot or below its head as the window sets them, on a leader from the part. */
function noteSvg(a: Anatomy, p: Plate['parts'][number], bands: Plate['bands'], c: PlateColours): string {
  const n = p.note
  const w = noteWords(p.part)
  const also = alsoWords(supporting(a, p.part.id))
  const tail = [w.origin, w.disk].filter(Boolean).join(' · ')
  const lines: { text: string; fill: string; mono?: boolean; accent?: string }[] = [
    ...(w.about ? wrap(w.about, n.width, 12).map(t => ({ text: t, fill: c.ink })) : []),
    ...(w.file ? wrap(w.file, n.width, 12, true).map(t => ({ text: t, fill: c.muted, mono: true })) : []),
    { text: [w.figures, tail].filter(Boolean).join(' · '), fill: c.muted, accent: p.part.from === 'fine-tune' ? w.origin ?? undefined : undefined },
    ...(also ? wrap(also, n.width, 12).map(t => ({ text: t, fill: c.muted })) : []),
  ]
  const first = n.band === 'above' ? bands.aboveBottom - 4 - (lines.length - 1) * LINE : n.anchor.y + 4 + 12
  const x = n.align === 'start' ? n.x : n.x + n.width
  const reach = n.align === 'start' ? 8 : -8
  const text = lines.map((l, i) => {
    const body = l.accent && l.text.includes(l.accent)
      ? `${esc(l.text.slice(0, l.text.indexOf(l.accent)))}<tspan fill="${c.accent}" font-weight="600">${esc(l.accent)}</tspan>${esc(l.text.slice(l.text.indexOf(l.accent) + l.accent.length))}`
      : esc(l.text)
    return `<text x="${x}" y="${first + i * LINE}" font-size="12" fill="${l.fill}"${l.mono ? ` font-family="${MONO}"` : ''} text-anchor="${n.align}">${body}</text>`
  })
  return `
<circle cx="${n.dot.x}" cy="${n.dot.y}" r="2.2" fill="${c.ink}"/><path d="M${n.dot.x} ${n.dot.y} L${n.anchor.x + reach} ${n.anchor.y} h${-reach}" fill="none" stroke="${c.muted}" stroke-width="0.8"/>
<g><title>${esc(flowWords(a, p.part.id))}</title>${text.join('')}</g>`
}

/** A single file: its stack of layers, its ends either side, its facts on leaders at its corners, its legend beneath. */
function singleBody(a: Anatomy, width: number, c: PlateColours): { svg: string; height: number } {
  const part = drawn(a)[0]
  if (!part) return { svg: '', height: 0 }
  const s = study(width, part.facts.layers)
  const layers = Math.max(1, part.facts.layers ?? 12)
  const leaf = leafOf(part.facts.layers)
  const leaves = Array.from({ length: layers }, (_, k) => layers - 1 - k).map(i => {
    const y = s.y + 10 + i * leaf
    const stroke = `stroke="${c.ink}" stroke-opacity="0.62" stroke-width="0.8"`
    return `<path d="M${s.x} ${y} l${STACK_DEPTH} -10 h${s.w} l${-STACK_DEPTH} 10 z" fill="${c.surface}" ${stroke}/><rect x="${s.x}" y="${y}" width="${s.w}" height="${leaf}" fill="${c.surface}" ${stroke}/><rect x="${s.x}" y="${y}" width="${s.w}" height="${leaf}" fill="url(#hatch)"/><path d="M${s.x + s.w} ${y} l${STACK_DEPTH} -10 v${leaf} l${-STACK_DEPTH} 10 z" fill="${c.surface}" ${stroke}/>`
  })
  const cx = s.x + s.w / 2
  const label = `<rect x="${cx - s.w / 2 + 20}" y="${s.mid - 22}" width="${s.w - 40}" height="40" rx="4" fill="${c.surface}"/><text x="${cx}" y="${s.mid - 3}" font-size="14" font-weight="600" fill="${c.ink}" text-anchor="middle">${esc(part.label)}</text><text x="${cx}" y="${s.mid + 13}" font-size="12" fill="${c.muted}" text-anchor="middle">${esc(layerWords(part))}</text>`
  const end = (x: number, words: string | undefined, anchor: 'start' | 'end') => (words ? `<circle cx="${x}" cy="${s.mid}" r="5" fill="${c.page}" stroke="${c.ink}" stroke-width="1.3"/><text x="${anchor === 'end' ? x - 12 : x + 12}" y="${s.mid + 4.5}" font-size="13" font-weight="600" fill="${c.ink}" text-anchor="${anchor}">${esc(words)}</text>` : '')
  const flows = `<line x1="${s.inAt}" y1="${s.mid}" x2="${s.x - 6}" y2="${s.mid}" stroke="${c.ink}" stroke-width="1.3" marker-end="url(#arrow)"/><line x1="${s.right + 6}" y1="${s.mid}" x2="${s.outAt - 6}" y2="${s.mid}" stroke="${c.ink}" stroke-width="1.3" marker-end="url(#arrow)"/>`
  const facts = studyFacts(part.facts).map(f => {
    const k = corner(s, f.corner)
    const left = f.corner.endsWith('left')
    const x = left ? k.anchor.x - 8 : k.anchor.x + 8
    return `<circle cx="${k.dot.x}" cy="${k.dot.y}" r="2.2" fill="${c.ink}"/><line x1="${k.dot.x}" y1="${k.dot.y}" x2="${k.anchor.x}" y2="${k.anchor.y}" stroke="${c.muted}" stroke-width="0.8"/><text x="${x}" y="${k.anchor.y - 3}" font-size="12" font-weight="600" fill="${c.ink}" text-anchor="${left ? 'end' : 'start'}">${esc(f.term)}</text><text x="${x}" y="${k.anchor.y + 13}" font-size="12" fill="${c.muted}" text-anchor="${left ? 'end' : 'start'}">${esc(f.words)}</text>`
  })
  const l = legendWords(part, supporting(a, part.id))
  const top = s.y + s.h + 44
  const legend = [l.about && [l.about, c.ink, false], [l.file, c.muted, true], [l.figures, c.muted, false], l.also && [l.also, c.muted, false]].filter((x): x is [string, string, boolean] => Array.isArray(x))
    .map(([t, fill, mono], i) => `<text x="${width / 2}" y="${top + i * 18}" font-size="12" fill="${fill}"${mono ? ` font-family="${MONO}"` : ''} text-anchor="middle">${esc(t)}</text>`)
  return { svg: [...leaves, label, flows, end(s.inAt - 5, a.inputs[0]?.label, 'end'), end(s.outAt, a.outputs[0]?.label, 'start'), ...facts, ...legend].join('\n'), height: s.height }
}
