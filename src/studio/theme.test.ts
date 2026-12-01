import { readFileSync } from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_THEME, MODES, PALETTES, THEME_KEY, THEME_SCRIPT, chooseTheme, readTheme, showTheme } from './theme'
import type { Theme } from './theme'

const ALL: Theme[] = MODES.flatMap(mode => PALETTES.map(palette => ({ mode, palette })))
const root = () => {
  const attributes = new Map<string, string>()
  return { attributes, setAttribute: (n: string, v: string) => void attributes.set(n, v), removeAttribute: (n: string) => void attributes.delete(n) }
}
const store = (value: string | null) => ({ getItem: (k: string) => (k === THEME_KEY ? value : null) })
afterEach(() => vi.unstubAllGlobals())

describe('the theme', () => {
  it('is what was kept, or the default for what can\'t be read', () => {
    for (const theme of ALL) expect(readTheme(() => store(JSON.stringify(theme)))).toEqual(theme)
    for (const bad of [null, 'null', '{', '[]', '7', '{"mode":"<b>","palette":1}']) expect(readTheme(() => store(bad)), String(bad)).toEqual(DEFAULT_THEME)
    expect(readTheme(() => { throw new Error('no storage') })).toEqual(DEFAULT_THEME)
  })

  it('leaves light and dark to the system\'s, when it is to be followed', () => {
    const r = root()
    showTheme({ mode: 'dark', palette: 'neutral' }, r)
    expect([...r.attributes]).toEqual([['data-theme', 'dark'], ['data-palette', 'neutral']])
    showTheme({ mode: 'system', palette: 'fornax' }, r)
    expect(r.attributes.size).toBe(0)
  })

  it.each(ALL)('is on the page before its first paint: $mode, $palette', theme => {
    const early = root()
    vm.runInNewContext(THEME_SCRIPT, { localStorage: store(JSON.stringify(theme)), document: { documentElement: early } })
    const later = root()
    showTheme(theme, later)
    expect([...early.attributes]).toEqual([...later.attributes])
  })

  it('comes to no harm from what is kept, or from no storage', () => {
    for (const bad of ['{', 'null', '{"mode":"\\"><script>"}']) {
      const r = root()
      vm.runInNewContext(THEME_SCRIPT, { localStorage: store(bad), document: { documentElement: r } })
      expect(r.attributes.size).toBe(0)
    }
    expect(() => vm.runInNewContext(THEME_SCRIPT, {}) as unknown).not.toThrow()
  })

  it('applies at once when chosen, is kept, and is told to the desktop app', () => {
    const r = root()
    const kept = new Map<string, string>()
    const setTheme = vi.fn()
    vi.stubGlobal('document', { documentElement: r })
    vi.stubGlobal('window', { localStorage: { setItem: (k: string, v: string) => void kept.set(k, v), getItem: (k: string) => kept.get(k) ?? null }, studioNative: { setTheme } })
    const theme: Theme = { mode: 'light', palette: 'neutral' }
    chooseTheme(theme)
    expect(r.attributes.get('data-theme')).toBe('light')
    expect(readTheme()).toEqual(theme)
    expect(setTheme).toHaveBeenCalledWith(theme)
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
