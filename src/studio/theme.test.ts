import { readFileSync } from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { COLOR_SCHEME_SCRIPT } from '@liberation-data/desk/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_PALETTE, PALETTES, SCHEME_KEY, THEME_KEY, THEME_SCRIPT, choosePalette, currentPalette, migrateMode, readPalette, showPalette, subscribePalette } from './theme'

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

/** Every custom property a :root rule sets that holds for this theme, the later or more particular rule winning. */
function tokens(mode: 'light' | 'dark', palette: string): Map<string, string> {
  const set = new Map<string, { value: string; weight: number }>()
  for (const [, selector = '', body = ''] of SHEETS.matchAll(/(:root(?:\[[^\]]*\]|:not\([^)]*\))*)\s*\{([^}]*)\}/g)) {
    if (selector.includes('data-palette="neutral"') && palette !== 'neutral') continue
    const dark = selector.includes(':not([data-theme="light"])') || selector.includes('[data-theme="dark"]')
    if (dark && mode !== 'dark') continue
    const weight = (selector.match(/\[/g) ?? []).length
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
  const hex = /^#([0-9a-f]{6})$/i.exec(value)?.[1]
  if (hex) return [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16)) as unknown as Rgb
  const rgb = /^rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)%\)$/.exec(value)
  if (!rgb) throw new Error(`not a colour this test reads: ${value}`)
  const a = Number(rgb[4]) / 100
  return [1, 2, 3].map(i => Number(rgb[i]) * a + (over[i - 1] ?? 0) * (1 - a)) as unknown as Rgb
}
const mix = (a: Rgb, share: number, b: Rgb) => a.map((v, i) => v * share + (b[i] ?? 0) * (1 - share)) as unknown as Rgb
const luminance = (c: Rgb) => c.map(v => v / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  .reduce((sum, v, i) => sum + v * ([0.2126, 0.7152, 0.0722][i] ?? 0), 0)
const contrast = (a: Rgb, b: Rgb) => {
  const [hi = 0, lo = 0] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

describe.each(['light', 'dark'].flatMap(mode => PALETTES.map(palette => [mode as 'light' | 'dark', palette] as const)))('%s, %s', (mode, palette) => {
  const t = tokens(mode, palette)
  const c = (name: string, over?: Rgb) => color(t, `var(${name})`, over)
  const surfaces = ['--desk-surface', '--desk-titlebar', '--desk-page'] as const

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
  it('a button in the accent reads, and links and the focus ring show', () => {
    expect(contrast(c('--desk-on-accent'), c('--desk-accent'))).toBeGreaterThanOrEqual(4.5)
    for (const name of surfaces) expect(contrast(c('--desk-accent'), c(name)), name).toBeGreaterThanOrEqual(3)
    // Behind the windows, at the wall's top and bottom, where the dock and the welcome's buttons are.
    for (const wall of (t.get('--studio-wall') ?? '').match(/#[0-9a-f]{6}/gi) ?? []) expect(contrast(c('--desk-accent'), color(t, wall)), wall).toBeGreaterThanOrEqual(3)
  })
  it('failures, notices and badges read', () => {
    const surface = c('--desk-surface'), ember = c('--studio-ember')
    expect(contrast(c('--desk-bad'), surface)).toBeGreaterThanOrEqual(4.5)
    for (const share of [0.1, 0.14, 0.22]) expect(contrast(c('--desk-ink'), mix(ember, share, surface))).toBeGreaterThanOrEqual(7)
    expect(contrast(c('--studio-on-ember'), ember)).toBeGreaterThanOrEqual(4.5)
    expect(contrast(c('--desk-badge-ink'), c('--desk-badge'))).toBeGreaterThanOrEqual(4.5)
  })
  it('an error in the log reads, and so does what says the backend failed', () => {
    // studio.css's mixes.
    expect(contrast(mix(c('--desk-bad'), 0.8, c('--desk-ink')), c('--desk-page'))).toBeGreaterThanOrEqual(4.5)
    expect(contrast(c('--desk-ink'), mix(c('--desk-bad'), 0.12, c('--desk-surface')))).toBeGreaterThanOrEqual(7)
  })
  it('text straight on the wall reads', () => {
    const wall = (t.get('--studio-wall') ?? '').match(/#[0-9a-f]{6}/gi) ?? []
    expect(wall.length).toBeGreaterThan(1)
    for (const at of wall) expect(contrast(c('--studio-on-wall', color(t, at)), color(t, at))).toBeGreaterThanOrEqual(4.5)
  })
  it('has the system\'s own controls and scrollbars to match', () => expect(t.get('color-scheme')).toBe(mode))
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

  it('leaves an empty desk\'s title in the on-wallpaper panel\'s ink, as Desk asks, not the colour Studio gives a hint\'s title', () => {
    expect(sheet('studio.css')).toMatch(/\.studio-hint h2 \{[^}]*color:/)
    expect(sheet('studio.css')).toMatch(/\n\.studio-hint-panel\.desk-on-wallpaper h2 \{ color: inherit; \}/)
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
