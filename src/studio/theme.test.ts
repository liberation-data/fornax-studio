import { existsSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { COLOR_SCHEME_SCRIPT } from '@liberation-data/desk/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_PALETTE, DEFAULT_WALL, PALETTES, SCHEME_KEY, THEME_KEY, THEME_SCRIPT, WALLS, choosePalette, chooseWall, currentPalette, currentWall, migrateMode, readPalette, readWall, showPalette, showWall, subscribePalette } from './theme'
import { offersWall } from './Colours'
import { HOST_ACCENT_TOKENS } from './hosted'

const root = () => {
  const attributes = new Map<string, string>()
  return { attributes, setAttribute: (n: string, v: string) => void attributes.set(n, v), removeAttribute: (n: string) => void attributes.delete(n) }
}
const store = (value: string | null) => ({ getItem: (k: string) => (k === THEME_KEY ? value : null) })
/** A browser's storage, as a map, for what is written as well as read. */
const storage = (entries: Record<string, string> = {}) => {
  const kept = new Map(Object.entries(entries))
  return { kept, getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) }
}
afterEach(() => vi.unstubAllGlobals())

describe('the palette', () => {
  it('is what was kept, or the default for what can\'t be read', () => {
    for (const palette of PALETTES) expect(readPalette(() => store(JSON.stringify({ palette })))).toBe(palette)
    // Kept before Desk had Appearance, beside the mode.
    expect(readPalette(() => store(JSON.stringify({ mode: 'dark', palette: 'neutral' })))).toBe('neutral')
    for (const bad of [null, 'null', '{', '[]', '7', '{"palette":1}', '{"palette":"<b>"}']) expect(readPalette(() => store(bad)), String(bad)).toBe(DEFAULT_PALETTE)
    expect(readPalette(() => { throw new Error('no storage') })).toBe(DEFAULT_PALETTE)
  })

  it('is on the page as data-palette, but for Fornax\'s own, which is the sheet\'s default', () => {
    const r = root()
    showPalette('neutral', r)
    expect([...r.attributes]).toEqual([['data-palette', 'neutral']])
    showPalette('fornax', r)
    expect(r.attributes.size).toBe(0)
  })

  it.each(PALETTES)('is on the page before its first paint: %s', palette => {
    const early = root()
    vm.runInNewContext(THEME_SCRIPT, { localStorage: storage({ [THEME_KEY]: JSON.stringify({ palette }) }), document: { documentElement: early } })
    const later = root()
    showPalette(palette, later)
    expect([...early.attributes]).toEqual([...later.attributes])
  })

  it('comes to no harm from what is kept, or from no storage', () => {
    for (const bad of ['{', 'null', '[]', '{"palette":"\\"><script>"}']) {
      const r = root()
      vm.runInNewContext(THEME_SCRIPT, { localStorage: storage({ [THEME_KEY]: bad }), document: { documentElement: r } })
      expect(r.attributes.size).toBe(0)
    }
    expect(() => vm.runInNewContext(THEME_SCRIPT, {}) as unknown).not.toThrow()
  })

  it('applies at once when chosen, is kept, and tells whatever shows it', () => {
    const r = root()
    const kept = storage()
    vi.stubGlobal('document', { documentElement: r })
    vi.stubGlobal('window', { localStorage: kept })
    const told = vi.fn()
    const stop = subscribePalette(told)
    choosePalette('neutral')
    expect(r.attributes.get('data-palette')).toBe('neutral')
    expect(readPalette()).toBe('neutral')
    expect(currentPalette()).toBe('neutral')
    expect(told).toHaveBeenCalledOnce()
    stop()
    choosePalette('fornax')
    expect(told).toHaveBeenCalledOnce()
    expect(JSON.parse(kept.getItem(THEME_KEY) ?? '')).toEqual({ palette: 'fornax' })
  })
})

describe('the wall (#153)', () => {
  it('is what was kept, or embers for what can\'t be read', () => {
    for (const wall of WALLS) expect(readWall(() => store(JSON.stringify({ palette: 'fornax', wall })))).toBe(wall)
    for (const bad of [null, '{', '[]', '{"wall":1}', '{"wall":"<b>"}', '{"palette":"neutral"}']) expect(readWall(() => store(bad)), String(bad)).toBe(DEFAULT_WALL)
    expect(readWall(() => { throw new Error('no storage') })).toBe(DEFAULT_WALL)
  })

  it('is on the page as data-wall, but for embers, the sheet\'s default', () => {
    const r = root()
    showWall('clay', r)
    expect([...r.attributes]).toEqual([['data-wall', 'clay']])
    showWall('embers', r)
    expect(r.attributes.size).toBe(0)
  })

  it.each(WALLS)('is on the page before its first paint, beside the palette: %s', wall => {
    const early = root()
    vm.runInNewContext(THEME_SCRIPT, { localStorage: storage({ [THEME_KEY]: JSON.stringify({ palette: 'neutral', wall }) }), document: { documentElement: early } })
    const later = root()
    showPalette('neutral', later)
    showWall(wall, later)
    expect([...early.attributes]).toEqual([...later.attributes])
  })

  it('is on the page before its first paint as readWall reads it, whatever is kept', () => {
    for (const bad of ['{"wall":["clay"]}', '{"wall":"<b>"}', '{"wall":"\\"><script>"}', '{"wall":null}']) {
      const early = root()
      vm.runInNewContext(THEME_SCRIPT, { localStorage: storage({ [THEME_KEY]: bad }), document: { documentElement: early } })
      const later = root()
      showWall(readWall(() => store(bad)), later)
      expect([...early.attributes], bad).toEqual([...later.attributes])
    }
  })

  it('applies at once when chosen, is kept beside the palette, and tells whatever shows it', () => {
    const r = root()
    const kept = storage({ [THEME_KEY]: JSON.stringify({ palette: 'fornax' }) })
    vi.stubGlobal('document', { documentElement: r })
    vi.stubGlobal('window', { localStorage: kept })
    const told = vi.fn()
    const stop = subscribePalette(told)
    chooseWall('clay')
    expect(r.attributes.get('data-wall')).toBe('clay')
    expect([readWall(), currentWall(), told.mock.calls.length]).toEqual(['clay', 'clay', 1])
    // a palette chosen afterwards keeps the wall, and the wall the palette
    choosePalette('neutral')
    expect(JSON.parse(kept.getItem(THEME_KEY) ?? '')).toEqual({ palette: 'neutral', wall: 'clay' })
    chooseWall('embers')
    expect(JSON.parse(kept.getItem(THEME_KEY) ?? '')).toEqual({ palette: 'neutral', wall: 'embers' })
    expect(r.attributes.has('data-wall')).toBe(false)
    stop()
  })

  it('starts the kept choices again when what was kept can\'t be read', () => {
    const kept = storage({ [THEME_KEY]: '{' })
    vi.stubGlobal('document', { documentElement: root() })
    chooseWall('clay', () => kept)
    expect(JSON.parse(kept.getItem(THEME_KEY) ?? '')).toEqual({ wall: 'clay' })
  })

  it('is offered only where it is drawn: Fornax\'s palette, with no host\'s wallpaper over it', () => {
    expect([offersWall('fornax', false), offersWall('fornax', true), offersWall('neutral', false)]).toEqual([true, false, false])
  })
})

describe('the scheme Studio kept before Desk\'s Appearance', () => {
  const cases = [
    { kept: { mode: 'dark', palette: 'neutral' }, desk: null, scheme: 'dark' },
    { kept: { mode: 'light' }, desk: null, scheme: 'light' },
    // Following the system is Desk's default: nothing to move.
    { kept: { mode: 'system', palette: 'neutral' }, desk: null, scheme: null },
    // Desk's own choice is newer: it stands.
    { kept: { mode: 'dark' }, desk: 'light', scheme: 'light' },
    { kept: { mode: '<b>' }, desk: null, scheme: null },
  ] as const

  it.each(cases)('moves to Desk\'s key once, and leaves the palette: $kept.mode over $desk', ({ kept, desk, scheme }) => {
    const s = storage({ [THEME_KEY]: JSON.stringify(kept), ...(desk ? { [SCHEME_KEY]: desk } : {}) })
    migrateMode(() => s)
    expect(s.getItem(SCHEME_KEY)).toBe(scheme)
    const { mode: _mode, ...rest } = kept as { mode: string; palette?: string }
    expect(JSON.parse(s.getItem(THEME_KEY) ?? '')).toEqual(rest)
    // Once: a later choice of Desk's is not put back.
    s.removeItem(SCHEME_KEY)
    migrateMode(() => s)
    expect(s.getItem(SCHEME_KEY)).toBeNull()
  })

  it.each(cases)('moves the same in the page\'s head, before Desk\'s script puts it on the page: $kept.mode over $desk', ({ kept, desk, scheme }) => {
    const s = storage({ [THEME_KEY]: JSON.stringify(kept), ...(desk ? { [SCHEME_KEY]: desk } : {}) })
    const r = root()
    vm.runInNewContext(`${THEME_SCRIPT};${COLOR_SCHEME_SCRIPT}`, { localStorage: s, document: { documentElement: r } })
    expect(s.getItem(SCHEME_KEY)).toBe(scheme)
    expect(r.attributes.get('data-theme') ?? null).toBe(scheme)
    const by = storage({ [THEME_KEY]: JSON.stringify(kept), ...(desk ? { [SCHEME_KEY]: desk } : {}) })
    migrateMode(() => by)
    expect([...s.kept]).toEqual([...by.kept])
  })

  it('leaves storage alone when there is no mode to move, or nothing it can read', () => {
    for (const value of [JSON.stringify({ palette: 'neutral' }), '{', '[]']) {
      const s = storage({ [THEME_KEY]: value })
      migrateMode(() => s)
      expect([...s.kept]).toEqual([[THEME_KEY, value]])
    }
    expect(() => migrateMode(() => { throw new Error('no storage') })).not.toThrow()
  })
})

/* ── Contrast: theme.css over desk's own sheet, as the browser would read them. ── */

const sheet = (file: string) => readFileSync(path.join(import.meta.dirname, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const SHEETS = sheet('../../node_modules/@liberation-data/desk/dist/desk.css') + sheet('theme.css')

/**
 * Every custom property a :root rule sets that holds for this theme, the later or more particular rule winning. Desk's
 * own are in :where() (desk#414, Desk 0.84), so they have no specificity and any of theme.css's wins over them.
 */
function tokens(mode: 'light' | 'dark', palette: string, wall = 'embers', hostWallpaper = false, sheets = SHEETS): Map<string, string> {
  const set = new Map<string, { value: string; weight: number }>()
  for (const [, where, selector = '', body = ''] of sheets.matchAll(/(?:^|[\s}])(:where\()?(:root(?:\[[^\]]*\]|:not\([^)]*\))*)(?:,[^{]*)?\)?\s*\{([^}]*)\}/g)) {
    if (selector.includes(':not([data-host-wallpaper])') && hostWallpaper) continue
    if (selector.includes('data-palette="neutral"') && palette !== 'neutral') continue
    if (selector.includes('data-wall="clay"') && wall !== 'clay') continue
    const dark = selector.includes(':not([data-theme="light"])') || selector.includes('[data-theme="dark"]')
    if (dark && mode !== 'dark') continue
    const weight = where ? -1 : (selector.match(/\[/g) ?? []).length
    for (const [, name = '', value = ''] of body.matchAll(/(--[\w-]+|color-scheme)\s*:\s*([^;]+);/g)) {
      if (weight >= (set.get(name)?.weight ?? -1)) set.set(name, { value: value.trim(), weight })
    }
  }
  return new Map([...set].map(([name, { value }]) => [name, value]))
}

type Rgb = readonly [number, number, number]
function color(theme: Map<string, string>, value: string, over: Rgb = [0, 0, 0]): Rgb {
  const ref = /^var\((--[\w-]+)\)$/.exec(value)
  if (ref) return color(theme, theme.get(ref[1] ?? '') ?? '', over)
  const mixed = /^color-mix\(in oklch, (.+) (\S+), (var\(--[\w-]+\))\)$/.exec(value)
  if (mixed) {
    // theme.css's switches are all or nothing (the accent, #246), so the mix is one of its colours, as the browser draws it.
    const share = /^var\((--[\w-]+)\)$/.exec(mixed[2] ?? '')?.[1]
    const at = share ? theme.get(share) : mixed[2]
    expect(['100%', '0%'], value).toContain(at)
    return color(theme, (at === '100%' ? mixed[1] : mixed[3]) ?? '', over)
  }
  const lch = /^oklch\((\S+) (\S+) (\S+)\)$/.exec(value)
  if (lch) {
    const n = (v: string) => Number(/^var\((--[\w-]+)\)$/.exec(v) ? theme.get(v.slice(4, -1)) : v)
    return oklch(n(lch[1] ?? ''), n(lch[2] ?? ''), n(lch[3] ?? ''))
  }
  const hex = /^#([0-9a-f]{6})$/i.exec(value)?.[1]
  if (hex) return [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16)) as unknown as Rgb
  const rgb = /^rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)%\)$/.exec(value)
  if (!rgb) throw new Error(`not a colour this test reads: ${value}`)
  const a = Number(rgb[4]) / 100
  return [1, 2, 3].map(i => Number(rgb[i]) * a + (over[i - 1] ?? 0) * (1 - a)) as unknown as Rgb
}
/** An oklch colour in sRGB, 0–255 (Björn Ottosson's matrices); out of gamut fails, as the browser would clip it. */
function oklch(l: number, c: number, h: number): Rgb {
  const a = c * Math.cos((h * Math.PI) / 180), b = c * Math.sin((h * Math.PI) / 180)
  const [lc, mc, sc] = [l + 0.3963377774 * a + 0.2158037573 * b, l - 0.1055613458 * a - 0.0638541728 * b, l - 0.0894841775 * a - 1.291485548 * b]
    .map(v => v ** 3) as [number, number, number]
  const linear = [
    4.0767416621 * lc - 3.3077115913 * mc + 0.2309699292 * sc,
    -1.2684380046 * lc + 2.6097574011 * mc - 0.3413193965 * sc,
    -0.0041960863 * lc - 0.7034186147 * mc + 1.707614701 * sc,
  ]
  for (const v of linear) expect(v, `oklch(${l} ${c} ${h}) is in sRGB`).toBeGreaterThanOrEqual(-1e-4)
  for (const v of linear) expect(v, `oklch(${l} ${c} ${h}) is in sRGB`).toBeLessThanOrEqual(1 + 1e-4)
  const encode = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)
  return linear.map(v => Math.round(Math.min(1, Math.max(0, encode(v))) * 255)) as unknown as Rgb
}
/** An sRGB colour, 0–255, as OKLCH (the inverse of oklch() above). */
function toOklch(rgb: Rgb): [number, number, number] {
  const [r, g, b] = rgb.map(v => v / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [number, number, number]
  const [l, m, s] = [0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b, 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b, 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b].map(Math.cbrt) as [number, number, number]
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  return [L, Math.hypot(A, B), ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360]
}
/** oklch() as the browser draws one out of sRGB: each channel clipped. */
function oklchClipped(l: number, c: number, h: number): Rgb {
  const a = c * Math.cos((h * Math.PI) / 180), b = c * Math.sin((h * Math.PI) / 180)
  const [lc, mc, sc] = [l + 0.3963377774 * a + 0.2158037573 * b, l - 0.1055613458 * a - 0.0638541728 * b, l - 0.0894841775 * a - 1.291485548 * b].map(v => v ** 3) as [number, number, number]
  const encode = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)
  return [4.0767416621 * lc - 3.3077115913 * mc + 0.2309699292 * sc, -1.2684380046 * lc + 2.6097574011 * mc - 0.3413193965 * sc, -0.0041960863 * lc - 0.7034186147 * mc + 1.707614701 * sc]
    .map(v => Math.round(Math.min(1, Math.max(0, encode(Math.min(1, Math.max(0, v))))) * 255)) as unknown as Rgb
}
/**
 * What Desk 0.84+ paints from the accent (tokens.css, desk#391, #416): the fill under the accent's words, the focus
 * ring and the link (the same, with no --desk-link-ink), and the mark, from the parameters each scheme sets. jsdom has no
 * relative colour, so this works the formulas out as the browser would.
 */
function derived(t: Map<string, string>, c: (name: string) => Rgb) {
  const n = (name: string) => Number.parseFloat(t.get(name) ?? '')
  const [l, ch, h] = toOklch(c('--desk-accent'))
  const fill = (t.get('--desk-accent-fill') ?? '').trim() ? c('--desk-accent-fill') : oklchClipped(Math.min(l, 0.53), ch, h)
  const white = n('--desk-link-white') / 100
  const capped = toOklch(oklchClipped(Math.min(l, n('--desk-link-cap')), ch, h))
  // color-mix(in oklab, …, white W%): white is L 1, a 0, b 0.
  const [ml, mc] = [capped[0] * (1 - white) + white, capped[1] * (1 - white)]
  const ring = oklchClipped(ml, mc, capped[2])
  const mark = oklchClipped(Math.min(Math.max(l, n('--desk-mark-floor')), n('--desk-mark-cap')), Math.min(ch, n('--desk-mark-chroma')), h)
  return { fill, ring, link: ring, mark }
}
const mix = (a: Rgb, share: number, b: Rgb) => a.map((v, i) => v * share + (b[i] ?? 0) * (1 - share)) as unknown as Rgb
const luminance = (c: Rgb) => c.map(v => v / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  .reduce((sum, v, i) => sum + v * ([0.2126, 0.7152, 0.0722][i] ?? 0), 0)
const contrast = (a: Rgb, b: Rgb) => {
  const [hi = 0, lo = 0] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

const DESK_SHEET = sheet('../../node_modules/@liberation-data/desk/dist/desk.css')
/** Desk's control edge where no theme sets one (fornax-studio#257): its ink at the share Desk's sheet mixes, on its surface. */
function deskControlEdge(ink: Rgb, surface: Rgb): Rgb {
  // Every use falls back to the same mix, so the share read is the one each control draws.
  const uses = DESK_SHEET.match(/var\(--desk-control-edge\b/g) ?? []
  const shares = [...DESK_SHEET.matchAll(/var\(--desk-control-edge, color-mix\(in srgb, var\(--desk-ink\) (\d+)%, var\(--desk-surface\)\)\)/g)].map(m => m[1])
  expect(uses.length, 'Desk\'s default control edge').toBeGreaterThan(0)
  expect(shares, 'Desk\'s default control edge').toEqual(uses.map(() => shares[0]))
  return mix(ink, Number(shares[0]) / 100, surface)
}

/** The ink's share in the welcome's control edge, on Studio's own wall (theme.css, fornax-studio#258). */
const WELCOME_EDGE_SHARE = Number(/\.desk-stage > \.studio-hint \{ --desk-control-edge: color-mix\(in srgb, var\(--desk-ink\) (\d+)%, var\(--desk-surface\)\); \}/
  .exec(sheet('theme.css'))?.[1]) / 100

// Hosted, the colours are the host's: Desk's own sets stand for a host's theme here, and its edge holds there too.
it.each(['light', 'dark'] as const)('a hosted Studio\'s controls show Desk\'s edge on a host\'s surfaces, %s (#257)', mode => {
  const host = tokens(mode, 'fornax', 'embers', true, DESK_SHEET)
  const c = (name: string, over?: Rgb) => color(host, `var(${name})`, over)
  const edge = deskControlEdge(c('--desk-ink'), c('--desk-surface'))
  for (const name of ['--desk-surface', '--desk-titlebar', '--desk-page', '--desk-ground']) expect(contrast(edge, c(name)), name).toBeGreaterThanOrEqual(3)
  expect(contrast(edge, c('--desk-field-bg', c('--desk-surface'))), 'a field').toBeGreaterThanOrEqual(3)
})

// Each palette, and Fornax's with each wall (the neutral palette has none of its own: clay chosen there changes nothing).
const LOOKS = [...PALETTES.map(palette => [palette, DEFAULT_WALL] as const), ...WALLS.filter(w => w !== DEFAULT_WALL).map(wall => ['fornax', wall] as const)]
// The accent in the primary hue (#246), and at 0%, each palette's own, so going back is as readable as going on.
const ACCENTS = ['100%', '0%'] as const
describe.each(['light', 'dark'].flatMap(mode => LOOKS.flatMap(([palette, wall]) => ACCENTS.map(accent => [mode as 'light' | 'dark', palette, wall, accent] as const))))('%s, %s, %s wall, accent primary at %s', (mode, palette, wall, accent) => {
  const t = tokens(mode, palette, wall)
  t.set('--studio-accent-primary', accent)
  const c = (name: string, over?: Rgb) => color(t, `var(${name})`, over)
  const surfaces = ['--desk-surface', '--desk-titlebar', '--desk-page'] as const
  // The wall's colours, top to bottom. On a picture (Fornax's palette), what sits on the wall sits on Desk's on-wallpaper
  // panel (App.tsx, HintPanel): the surface at the panel's opacity over each; on the neutral palette's plain wall, the wall.
  const picture = (t.get('--studio-wall-image') ?? 'none') !== 'none'
  const opacity = Number.parseFloat(t.get('--desk-stage-panel-opacity') ?? '') / 100
  const behind = ((t.get('--studio-wall') ?? '').match(/#[0-9a-f]{6}/gi) ?? [])
    .map(at => (picture ? mix(c('--desk-surface'), opacity, color(t, at)) : color(t, at)))

  it.each(surfaces)('text and quiet text read on %s', name => {
    expect(contrast(c('--desk-ink'), c(name))).toBeGreaterThanOrEqual(7)
    expect(contrast(c('--desk-muted'), c(name))).toBeGreaterThanOrEqual(4.5)
  })
  it('text reads in a field, and what can\'t be used now still reads', () => {
    const surface = c('--desk-surface')
    expect(contrast(c('--desk-ink'), c('--desk-field-bg', surface))).toBeGreaterThanOrEqual(7)
    expect(contrast(c('--desk-muted'), c('--desk-field-bg', surface))).toBeGreaterThanOrEqual(4.5)
    // studio.css: a disabled button's words are muted, on a twentieth of the ink.
    expect(contrast(c('--desk-muted'), mix(c('--desk-ink'), 0.05, surface))).toBeGreaterThanOrEqual(4.5)
  })
  it('a button in the accent reads on Desk\'s fill, links read, and the focus ring and marks show (Desk 0.84, #365)', () => {
    const { fill, ring, link, mark } = derived(t, c)
    expect(contrast(c('--desk-on-accent'), fill), 'the fill').toBeGreaterThanOrEqual(4.5)
    // Links are AA in either accent (#246, #262), as Desk draws them: --desk-link, worked out from the accent.
    for (const name of surfaces) expect(contrast(link, c(name)), `a link on ${name}`).toBeGreaterThanOrEqual(4.5)
    for (const name of surfaces) expect(contrast(ring, c(name)), `the ring on ${name}`).toBeGreaterThanOrEqual(3)
    for (const name of surfaces) expect(contrast(mark, c(name)), `a mark on ${name}`).toBeGreaterThanOrEqual(3)
    // A primary button under the pointer and pressed: Desk steps the fill 12% and 20% away from its words (desk#243,
    // desk#249). Its words AA in both.
    const away: Rgb = luminance(c('--desk-on-accent')) > 0.18 ? [0, 0, 0] : [255, 255, 255]
    expect(contrast(c('--desk-on-accent'), mix(fill, 0.88, away)), 'hovered').toBeGreaterThanOrEqual(4.5)
    expect(contrast(c('--desk-on-accent'), mix(fill, 0.8, away)), 'pressed').toBeGreaterThanOrEqual(4.5)
    // Behind the windows, where the welcome's buttons are: on the wall, or on the panel over the picture.
    for (const at of behind) expect(contrast(fill, at), String(at)).toBeGreaterThanOrEqual(3)
  })
  it('a control that can be used shows Desk\'s edge on every surface and around a field (fornax-studio#237, #242, #257)', () => {
    const edge = deskControlEdge(c('--desk-ink'), c('--desk-surface'))
    for (const name of surfaces) expect(contrast(edge, c(name)), name).toBeGreaterThanOrEqual(3)
    // Not the ground, which Studio's wall covers: the welcome's buttons are on the wall, or on the panel over the picture,
    // where theme.css gives them an edge with more of the ink (fornax-studio#258).
    const welcome = mix(c('--desk-ink'), WELCOME_EDGE_SHARE, c('--desk-surface'))
    for (const at of behind) expect(contrast(welcome, at), String(at)).toBeGreaterThanOrEqual(3)
    expect(contrast(welcome, c('--desk-surface')), 'the button\'s own fill').toBeGreaterThanOrEqual(3)
    // Desk edges a text field in it too, around the field's own ground.
    expect(contrast(edge, c('--desk-field-bg', c('--desk-surface'))), 'a field').toBeGreaterThanOrEqual(3)
  })
  it('a destructive button, Desk\'s fill, shows on every surface, its words read on it (fornax-studio#262, desk#250)', () => {
    expect(contrast(c('--desk-on-bad-fill'), c('--desk-bad-fill')), 'words').toBeGreaterThanOrEqual(4.5)
    for (const name of surfaces) expect(contrast(c('--desk-bad-fill'), c(name)), name).toBeGreaterThanOrEqual(3)
  })
  it('failures, notices and badges read', () => {
    const surface = c('--desk-surface'), accent = c('--studio-accent')
    expect(contrast(c('--desk-bad'), surface)).toBeGreaterThanOrEqual(4.5)
    for (const share of [0.1, 0.14, 0.22]) expect(contrast(c('--desk-ink'), mix(accent, share, surface))).toBeGreaterThanOrEqual(7)
    expect(contrast(c('--studio-on-accent'), accent)).toBeGreaterThanOrEqual(4.5)
    expect(contrast(c('--desk-badge-ink'), c('--desk-badge'))).toBeGreaterThanOrEqual(4.5)
  })
  it('a meter\'s fill shows on its track from end to end (#246)', () => {
    // studio.css: the track is a tenth of the ink over the surface; the fill runs from the soft accent to the accent.
    const track = mix(c('--desk-ink'), 0.1, c('--desk-surface'))
    // The soft end is a lighter start, only to be told from the track; the accent end is held to what ember had (2.46 at its lowest), which the primary hue does not fall below.
    expect(contrast(c('--studio-accent-soft'), track), 'soft').toBeGreaterThanOrEqual(1.5)
    expect(contrast(c('--studio-accent'), track), 'accent').toBeGreaterThanOrEqual(2.4)
  })
  it('an error in the log reads, and so does what says the backend failed', () => {
    // studio.css's mixes.
    expect(contrast(mix(c('--desk-bad'), 0.8, c('--desk-ink')), c('--desk-page'))).toBeGreaterThanOrEqual(4.5)
    expect(contrast(c('--desk-ink'), mix(c('--desk-bad'), 0.12, c('--desk-surface')))).toBeGreaterThanOrEqual(7)
  })
  it('text on the wall reads: straight on a plain wall, or on the panel over a picture', () => {
    expect(behind.length).toBeGreaterThan(1)
    expect(picture ? opacity : 1).toBeGreaterThan(0)
    for (const at of behind) expect(contrast(c('--studio-on-wall', at), at), String(at)).toBeGreaterThanOrEqual(4.5)
  })

  it('has a picture in Fornax\'s palette, its colours for the test above, and none in the neutral one', () => {
    expect(picture).toBe(palette === 'fornax')
    if (picture) expect(t.get('--studio-wall-image')).toContain(`/walls/${wall}.webp`)
    if (picture) expect(existsSync(path.join(import.meta.dirname, `../../public/walls/${wall}.webp`)), wall).toBe(true)
  })
  it('has the system\'s own controls and scrollbars to match', () => expect(t.get('color-scheme')).toBe(mode))
})

it.each(['light', 'dark'] as const)('leaves Desk\'s panel as Desk has it on a host\'s wallpaper, %s: its opacity is for one', mode => {
  const desk = (t: Map<string, string>) => t.get('--desk-stage-panel-opacity')
  expect(desk(tokens(mode, 'fornax', 'embers', true))).toBe(mode === 'light' ? '38%' : '42%')
  expect(desk(tokens(mode, 'fornax'))).not.toBe(desk(tokens(mode, 'fornax', 'embers', true)))
})

describe('theme.css', () => {
  /** The gate on Studio's own wall: neither a theme's wallpaper nor one the host draws itself (hosted.ts). */
  const WALL_GATE = /^:root:not\(\[data-host-wallpaper\]\):not\(\[data-host-draws-wallpaper\]\) /

  it('paints neither the studio nor the stage over a host\'s wallpaper, its theme\'s or one it draws, so the wallpaper shows', () => {
    const painting = [...sheet('theme.css').matchAll(/([^{}]+)\{([^}]*)\}/g)]
      .filter(([, selector = '', body = '']) => /(\.studio|\.desk-stage)\s*$/.test(selector.trim()) && /(^|;)\s*background\s*:/.test(body))
      .map(([, selector = '']) => selector.trim())
    expect(painting.length).toBeGreaterThan(1)
    for (const selector of painting) expect(selector).toMatch(WALL_GATE)
  })

  it('writes on the wall in its own colours only where the wall is drawn, so a host\'s wallpaper has the desk\'s', () => {
    const onWall = [...sheet('theme.css').matchAll(/([^{}]+)\{([^}]*)\}/g)]
      .filter(([, , body = '']) => /var\(--studio-on-wall/.test(body))
      .map(([, selector = '']) => selector.trim())
    expect(onWall.length).toBeGreaterThan(1)
    for (const selector of onWall) expect(selector).toMatch(WALL_GATE)
  })

  it('leaves a control that can be used to Desk\'s control edge, and gives one that can\'t the faint rule (#237, #257, #258)', () => {
    const css = sheet('studio.css')
    expect(css).not.toContain('--studio-control-edge')
    expect(css).not.toContain('--desk-control-edge:')
    // The one place Studio sets it: the welcome, on its own wall (#258); a host's wallpaper has Desk's.
    const set = [...sheet('theme.css').matchAll(/([^{}]+)\{[^}]*--desk-control-edge:[^}]*\}/g)].map(([, selector = '']) => selector.trim())
    expect(set).toEqual([':root:not([data-host-wallpaper]):not([data-host-draws-wallpaper]) .studio-screen .desk-stage > .studio-hint'])
    expect(sheet('../../node_modules/@liberation-data/desk/dist/desk.css')).toContain('border: 1px solid var(--desk-control-edge, ')
    expect(css).toMatch(/\.desk-button:disabled:not\(\[data-intent="quiet"\]\) \{ border-color: var\(--desk-rule\);/)
  })

  it('leaves a primary button to Desk\'s accent fill, leaves a destructive one to Desk\'s fill, and flattens one that can\'t be used (#262)', () => {
    const css = sheet('studio.css')
    // Desk fills a default button in the accent, and steps it when hovered and pressed, itself (desk#249).
    expect(css).not.toMatch(/\.desk-button\[data-intent="default"\]/)
    // Desk fills a destructive button in --desk-bad-fill, and steps it, itself (desk#250).
    expect(css).not.toMatch(/\.desk-button\[data-intent="destructive"\]/)
    // No confirmation rule of its own any more: a destructive action is filled there as anywhere.
    expect(css).not.toContain('.desk-alert-actions')
    // What can't be used now: muted words (as particular as Desk's intents, and later) on a flat ground (more particular).
    expect(css).toContain('\n.desk-button:disabled, .desk-segment:disabled')
    expect(css).toContain('\n.desk-button:disabled:not([data-intent="quiet"]) {')
  })


  it('leaves an empty desk\'s title in the on-wallpaper panel\'s ink, as Desk asks, not the colour Studio gives a hint\'s title', () => {
    expect(sheet('studio.css')).toMatch(/\.studio-hint h2 \{[^}]*color:/)
    expect(sheet('studio.css')).toMatch(/\n\.studio-hint-panel\.desk-on-wallpaper h2 \{ color: inherit; \}/)
  })

  it('starts the Models window\'s tab row where the pane title does, in logical padding, the rule still the window\'s width (#203)', () => {
    const row = /\.studio-models-tabs > \.desk-tabbar \{([^}]*)\}/.exec(sheet('studio.css'))?.[1] ?? ''
    expect(row).toMatch(/padding-inline:\s*calc\(var\(--desk-space-4\) - var\(--desk-space-3\)\)/)
    expect(row).not.toMatch(/margin|border/)
  })

  it('switches the accent in one place: each palette\'s own, ember in Fornax\'s, as Jasper asked back (#246, #262)', () => {
    const css = sheet('theme.css')
    expect(css.match(/--studio-accent-primary:/g)).toHaveLength(1)
    expect(css).toContain('--studio-accent-primary: 0%;')
    // Nothing else sets Desk's accent or badge, or Studio's: each palette gives only its own, for the switch to fall back to.
    for (const name of ['--desk-accent', '--desk-on-accent', '--desk-badge', '--desk-badge-ink', '--studio-accent', '--studio-on-accent']) {
      expect(css.match(new RegExp(`${name}:`, 'g')), name).toHaveLength(1)
    }
  })

  it('keeps ember for the brand: only theme.css names it, as each palette\'s own and the accent\'s way back, and a host\'s accent covers every accent Studio\'s sheet reads (#246)', () => {
    const others = readdirSync(import.meta.dirname).filter(f => /\.(css|tsx?)$/.test(f) && !/\.test\.tsx?$/.test(f) && f !== 'theme.css')
    for (const file of others) expect(readFileSync(path.join(import.meta.dirname, file), 'utf8'), file).not.toMatch(/--studio(-on)?-ember/)
    const reads = sheet('theme.css').match(/var\(--studio(-on)?-ember[\w-]*\)/g) ?? []
    expect(reads.sort()).toEqual(['var(--studio-ember)', 'var(--studio-ember-soft)', 'var(--studio-on-ember)'])
    const accents = new Set(sheet('studio.css').match(/--studio(-on)?-accent[\w-]*/g))
    expect(accents.size).toBeGreaterThan(0)
    for (const name of accents) expect(Object.keys(HOST_ACCENT_TOKENS), name).toContain(name)
  })

  it('says the same of the system\'s dark as of a chosen dark', () => {
    const css = sheet('theme.css')
    const of = (re: RegExp) => (re.exec(css)?.[1] ?? '').split(';').map(l => l.trim()).filter(Boolean)
    const dark = of(/\n:root\[data-theme="dark"\]\s*\{([^}]*)\}/)
    expect(dark.length).toBeGreaterThan(10)
    expect(of(/\n {2}:root:not\(\[data-theme="light"\]\)\s*\{([^}]*)\}/)).toEqual(dark)
    const neutral = of(/\n:root\[data-palette="neutral"\]\[data-theme="dark"\]\s*\{([^}]*)\}/)
    expect(neutral.length).toBeGreaterThan(10)
    expect(of(/\n {2}:root\[data-palette="neutral"\]:not\(\[data-theme="light"\]\)\s*\{([^}]*)\}/)).toEqual(neutral)
  })
})

describe('the sign-in notes', () => {
  it('wear Desk’s font: drawn outside the stage, they would otherwise take the browser’s serif', () => {
    const hint = /\n\.studio-hint\s*\{([^}]*)\}/.exec(sheet('studio.css'))?.[1] ?? ''
    expect(hint).toMatch(/font-family:\s*var\(--desk-font\)/)
  })
})

describe('links', () => {
  // Every link in a window is Desk's (.desk-link, painted --desk-link, #339); the empty desk's, on the wall, is the panel's ink (#194).
  it('take Desk’s link colour, worked out on the link, everywhere but the empty desk', () => {
    expect(sheet('studio.css')).toMatch(/\na\.desk-link \{ color: var\(--desk-link\); \}/)
    const dir = import.meta.dirname
    const bare = readdirSync(dir).filter(f => f.endsWith('.tsx') && f !== 'Welcome.tsx')
      .flatMap(f => (readFileSync(path.join(dir, f), 'utf8').match(/<a\s[^>]*>/g) ?? []).filter(a => !a.includes('className="desk-link"')).map(a => `${f}: ${a}`))
    expect(bare).toEqual([])
  })
})

describe('studio.css', () => {
  it('never draw the accent itself as a mark, a ring or words: Desk derives each (#365)', () => {
    expect(sheet('studio.css')).not.toContain('var(--desk-accent)')
  })
})
