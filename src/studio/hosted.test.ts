import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDesk } from '@liberation-data/desk'
import { DeskProvider, SettingsContent } from '@liberation-data/desk/react'
import { App, HOSTED_APPEARANCE, HintPanel, dockFor, onPicture, openFromQuery, renderHostedWindow, studioApp } from './App'
import { DOCK_ICONS } from './dockIcons'
import { glyphSvg, withHostImages } from './hostDock'
import { HOST_ACCENT_TOKENS, HOST_DRAWS_WALLPAPER, HOST_WALLPAPER, HOSTED_NOTE, isHosted, onHostWallpaper, shownWhen, signIn, wearHostTheme } from './hosted'
import { studioMenus } from './menus'
import { Models } from './Models'
import { StudioProvider } from './state'

afterEach(() => vi.unstubAllGlobals())

/** A bridge as a host puts on the page: Desk's protocol, and the login token the host adds. */
const bridge = (token: () => string | null | Promise<string | null> = () => 'v1.payload.mac') => ({ version: 1, send: () => {}, onMessage: () => () => {}, token })

describe('hosted', () => {
  it('is told by the host’s bridge on the page', () => {
    vi.stubGlobal('window', {})
    expect(isHosted()).toBe(false)
    vi.stubGlobal('deskHost', bridge())
    expect(isHosted()).toBe(true)
  })

  it('leaves out Memory, and keeps the rest, songs and video included (fornax-studio#143, #361); unhosted, everything', () => {
    expect(['models', 'chat', 'image', 'sound', 'video', 'inspect', 'transcribe', 'logs'].every(shownWhen(true))).toBe(true)
    expect(['memory'].some(shownWhen(true))).toBe(false)
    expect(['sound', 'video', 'memory'].every(shownWhen(false))).toBe(true)
  })

  it('has a dock of the work the host’s server does, and sends no tile of its own for the host to draw (#165)', () => {
    const items = dockFor(true).filter(entry => entry.type === 'item')
    expect(items.map(item => item.id)).toEqual(['models', 'chat', 'image', 'sound', 'video', 'inspect', 'transcribe'])
    for (const item of items) expect(item.type === 'item' && item.image).toBeUndefined()
    expect(dockFor(false)).toHaveLength(dockFor(true).length + 1)
  })

  it('hosted, gives each item its glyph’s picture once drawn, and none before, so the host draws its own tile behind it (#165)', () => {
    const drawn = withHostImages(dockFor(true), { chat: 'data:image/png;base64,AAAA' })
    const image = (id: string) => drawn.find(entry => entry.type === 'item' && entry.id === id)
    expect(image('chat')).toMatchObject({ image: 'data:image/png;base64,AAAA' })
    expect(image('models')).not.toHaveProperty('image')
    expect(drawn.map(entry => entry.type === 'item' ? entry.id : entry.type)).toEqual(dockFor(true).map(entry => entry.type === 'item' ? entry.id : entry.type))
  })

  it('draws a hosted glyph in the host’s dock ink, on nothing: no tile and none of Studio’s ember (#165)', () => {
    for (const path of Object.values(DOCK_ICONS)) {
      const svg = glyphSvg(path, 'rgb(255, 255, 255)')
      expect(svg).toContain('stroke="rgb(255, 255, 255)"')
      expect(svg).toContain(`d="${path}"`)
      expect(svg).not.toMatch(/<rect|<linearGradient|#d9601f|#a63d0c/i)
      expect(svg).toContain('fill="none"')
    }
  })

  it('standalone, keeps its own tiles: every item drawn from its glyph, and no picture for a host', () => {
    const items = dockFor(false).filter(entry => entry.type === 'item')
    expect(items.map(item => item.id)).toEqual(['models', 'chat', 'image', 'sound', 'video', 'inspect', 'transcribe', 'memory'])
    for (const item of items) {
      expect(item.type === 'item' && item.icon).toBeTruthy()
      expect(item.type === 'item' && item.image).toBeUndefined()
    }
  })

  it('offers no Memory and no unloading in its one menu, and no windows: they open from the host\'s dock (#114, #267)', () => {
    const menus = studioMenus({ desk: createDesk(), refresh: () => {}, widgets: [], hosted: true })
    expect(menus.map(menu => menu.id)).toEqual(['studio'])
    const labels: string[] = (typeof menus[0]!.items === 'function' ? menus[0]!.items() : menus[0]!.items).flatMap(item => ('label' in item && item.label ? [item.label] : []))
    expect(labels.slice(0, 2)).toEqual(['Reload the Cache', 'Arrange'])
    expect(labels.some(label => ['models', 'chat', 'logs', 'video', 'memory', 'Memory…', 'Unload Every Model', 'Window'].includes(label))).toBe(false)
  })

  it('opens from ?open= only the windows it has, so a link can’t bring back Memory', () => {
    vi.stubGlobal('window', {})
    vi.stubGlobal('deskHost', bridge())
    const desk = createDesk()
    openFromQuery('?open=song,video,memory,chat', desk, () => {})
    expect(desk.getState().windows.map(w => w.id)).toEqual(['sound', 'video', 'chat'])
  })

  it('draws nothing for a window it has no place for, however it was opened', () => {
    for (const id of ['memory']) expect(renderHostedWindow(id)).toBeNull()
    for (const id of ['models', 'chat', 'image', 'sound', 'video', 'inspect', 'transcribe', 'logs']) expect(renderHostedWindow(id)).not.toBeNull()
  })

  it('says in About what a workspace leaves out', () => {
    expect(studioApp(false, true).note).toBe(HOSTED_NOTE)
    expect(studioApp(false, false).note).not.toBe(HOSTED_NOTE)
  })

  it('has one Appearance in Settings, which says the host’s theme applies, in place of Desk’s rows (#268)', () => {
    vi.stubGlobal('window', {})
    const html = renderToStaticMarkup(createElement(DeskProvider, { app: studioApp(false, true), host: bridge(), children: createElement(SettingsContent) }))
    expect(html.match(/>Appearance</g)).toHaveLength(1)
    expect(html).toContain(HOSTED_APPEARANCE.note)
    expect(html).not.toContain('Follow the system')
    expect(html).not.toMatch(/>Memory<|>Other apps</)
  })

  it('offers nothing in Models until the placement says what the host\'s server takes', () => {
    vi.stubGlobal('window', {})
    const draw = (hosted: boolean) => renderToStaticMarkup(createElement(DeskProvider, { desk: createDesk(), children: createElement(StudioProvider, null, createElement(Models, { hosted })) }))
    expect(draw(false)).toContain('Get models')
    expect(draw(true)).not.toContain('Get models')
  })

  it('signs in before it shows the studio', () => {
    vi.stubGlobal('window', {})
    vi.stubGlobal('deskHost', bridge())
    const html = renderToStaticMarkup(createElement(App))
    expect(html).toContain('Signing in to this workspace')
    expect(html).not.toContain('desk-dock-item')
  })
})

describe('signing in', () => {
  it('trades the host’s token for the session cookie at /desk/session', async () => {
    const post = vi.fn(async () => new Response(null, { status: 204 }))
    expect(await signIn(bridge(), post)).toBe('signed in')
    expect(post).toHaveBeenCalledWith('/desk/session', expect.objectContaining({ method: 'POST', body: JSON.stringify({ token: 'v1.payload.mac' }) }))
  })

  it('takes a token given as a promise', async () => {
    expect(await signIn(bridge(async () => 'v1.a.b'), async () => new Response(null, { status: 204 }))).toBe('signed in')
  })

  it('has nothing to send without a token, or with one already given', async () => {
    const post = vi.fn()
    expect(await signIn(bridge(() => null), post)).toBe('no token')
    expect(await signIn({ version: 1 }, post)).toBe('no token')
    expect(await signIn(null, post)).toBe('no token')
    expect(post).not.toHaveBeenCalled()
  })

  it('is refused when the backend refuses, or can’t be reached', async () => {
    expect(await signIn(bridge(), async () => new Response(null, { status: 403 }))).toBe('refused')
    expect(await signIn(bridge(), async () => { throw new TypeError('offline') })).toBe('refused')
  })

  it('is refused, not left signing in for ever, when the host fails to give a token', async () => {
    const post = vi.fn()
    expect(await signIn(bridge(async () => { throw new Error('bridge gone') }), post)).toBe('refused')
    expect(post).not.toHaveBeenCalled()
  })
})

describe('the host’s theme', () => {
  const styled = () => {
    const set = new Map<string, string>()
    const root = {
      ownerDocument: {},
      style: { cssText: '', setProperty: (name: string, value: string) => set.set(name, value), removeProperty: (name: string) => set.delete(name), getPropertyValue: (name: string) => set.get(name) ?? '' },
      setAttribute: () => {}, removeAttribute: () => {}, getAttribute: () => null, dataset: {},
    } as unknown as HTMLElement
    return { set, root }
  }

  it('is worn whole, its accent too, and Studio’s own colours follow that accent (fornax-studio#188)', () => {
    const { set, root } = styled()
    wearHostTheme({ mode: 'dark', look: 'mac', tokens: { '--desk-accent': '#00f', '--desk-on-accent': '#fff', '--desk-surface': '#111' } }, root)
    expect(set.get('--desk-surface')).toBe('#111')
    expect(set.get('--desk-accent')).toBe('#00f')
    expect(set.get('--desk-on-accent')).toBe('#fff')
    for (const [name, value] of Object.entries(HOST_ACCENT_TOKENS)) expect(set.get(name), name).toBe(value)
    expect(set.get('--studio-accent')).toBe('var(--desk-accent)')
    expect(set.get('--studio-on-accent')).toBe('var(--desk-on-accent)')
    // Studio's badge is its accent, so on the host's accent its ink is the accent's
    expect(set.get('--desk-badge-ink')).toBe('var(--desk-on-accent)')
  })

  it('keeps a badge the host gives as the host gives it', () => {
    const { set, root } = styled()
    wearHostTheme({ mode: 'dark', look: 'mac', tokens: { '--desk-accent': '#00f', '--desk-badge': '#f00', '--desk-badge-ink': '#000' } }, root)
    expect(set.get('--desk-badge-ink')).toBe('#000')
  })

  it('inks Studio’s badge, the host’s accent, with the accent’s ink though the host gives a badge ink for a badge it does not give', () => {
    const { set, root } = styled()
    wearHostTheme({ mode: 'dark', look: 'mac', tokens: { '--desk-accent': '#ff0', '--desk-on-accent': '#000', '--desk-badge-ink': '#fff' } }, root)
    expect(set.get('--desk-badge-ink')).toBe('var(--desk-on-accent)')
  })

  it('takes the accent’s ink off the badge when a later theme gives a badge of its own without an ink', () => {
    const { set, root } = styled()
    wearHostTheme({ mode: 'dark', look: 'mac', tokens: { '--desk-accent': '#00f' } }, root)
    wearHostTheme({ mode: 'dark', look: 'mac', tokens: { '--desk-accent': '#00f', '--desk-badge': '#f00' } }, root)
    expect(set.has('--desk-badge-ink')).toBe(false)
  })

  it('leaves Studio’s own colours to it when the host gives no accent, and takes them back when a later theme drops it', () => {
    const { set, root } = styled()
    wearHostTheme({ mode: 'dark', look: 'mac', tokens: { '--desk-accent': '#00f', '--desk-on-accent': '#fff' } }, root)
    wearHostTheme({ mode: 'dark', look: 'mac', tokens: { '--desk-surface': '#111' } }, root)
    for (const name of [...Object.keys(HOST_ACCENT_TOKENS), '--desk-badge-ink']) expect(set.has(name), name).toBe(false)
  })

  // Studio fills its default buttons with its accent itself, for its dark words (theme.css, #365). A host's accent comes
  // with the host's words, so the fill goes back to Desk's, worked out for white words, unless the host gives its own.
  it('hands the accent fill back to Desk under a host’s accent, keeps a fill the host gives, and drops it with the accent (#365)', () => {
    const { set, root } = styled()
    wearHostTheme({ mode: 'dark', look: 'mac', tokens: { '--desk-accent': '#00f', '--desk-on-accent': '#fff' } }, root)
    expect(set.get('--desk-accent-fill')).toBe('initial')
    wearHostTheme({ mode: 'dark', look: 'mac', tokens: { '--desk-accent': '#ff0', '--desk-on-accent': '#000', '--desk-accent-fill': '#ff0' } }, root)
    expect(set.get('--desk-accent-fill')).toBe('#ff0')
    // The next theme's accent without a fill: the host's old fill goes (applyTheme), and Desk's comes back.
    wearHostTheme({ mode: 'dark', look: 'mac', tokens: { '--desk-accent': '#00f', '--desk-on-accent': '#fff' } }, root)
    expect(set.get('--desk-accent-fill')).toBe('initial')
    wearHostTheme({ mode: 'dark', look: 'mac', tokens: { '--desk-surface': '#111' } }, root)
    expect(set.has('--desk-accent-fill')).toBe(false)
  })

  it('leaves the control edge to the host or to Desk, which draws its own from the colours worn (#257)', () => {
    const { set, root } = styled()
    for (const tokens of [{ '--desk-surface': '#111' }, { '--desk-ink': '#eee' }, {}] as Record<string, string>[]) {
      wearHostTheme({ mode: 'dark', look: 'mac', tokens }, root)
      expect(set.has('--desk-control-edge'), JSON.stringify(tokens)).toBe(false)
    }
    wearHostTheme({ mode: 'dark', look: 'mac', tokens: { '--desk-control-edge': '#556' } }, root)
    expect(set.get('--desk-control-edge')).toBe('#556')
  })

  it('says on the root whether the host gave a wallpaper, for the desk to show it in place of Studio’s wall', () => {
    const attributes = new Set<string>()
    const root = {
      ownerDocument: {},
      style: { cssText: '', setProperty: () => {}, removeProperty: () => {}, getPropertyValue: () => '' },
      setAttribute: (name: string) => attributes.add(name), removeAttribute: (name: string) => attributes.delete(name),
      getAttribute: () => null, dataset: {},
    } as unknown as HTMLElement
    wearHostTheme({ mode: 'dark', look: 'mac', tokens: { '--desk-wallpaper': 'url(blob:x)' } }, root)
    expect(attributes.has(HOST_WALLPAPER)).toBe(true)
    wearHostTheme({ mode: 'dark', look: 'mac', tokens: { '--desk-surface': '#111' } }, root)
    expect(attributes.has(HOST_WALLPAPER)).toBe(false)
    wearHostTheme({ mode: 'light', look: 'mac', tokens: {}, wallpaper: 'linear-gradient(red, blue)' }, root)
    expect(attributes.has(HOST_WALLPAPER)).toBe(true)
    wearHostTheme({ mode: 'light', look: 'mac', tokens: { '--desk-wallpaper': ' ' }, wallpaper: '' }, root)
    expect(attributes.has(HOST_WALLPAPER)).toBe(false)
    // Desk lets a wallpaper field win over the token, so a blank field leaves the desk with none.
    wearHostTheme({ mode: 'light', look: 'mac', tokens: { '--desk-wallpaper': 'url(blob:x)' }, wallpaper: '' }, root)
    expect(attributes.has(HOST_WALLPAPER)).toBe(false)
  })

  it('is on a host\'s wallpaper when its theme has one, or when the host draws one itself', () => {
    const root = (...names: string[]) => ({ hasAttribute: (name: string) => names.includes(name) }) as unknown as Element
    expect(HOST_DRAWS_WALLPAPER).toBe('data-host-draws-wallpaper')
    expect(onHostWallpaper(root(HOST_WALLPAPER))).toBe(true)
    expect(onHostWallpaper(root(HOST_DRAWS_WALLPAPER)), 'a host that draws it, though its theme has none').toBe(true)
    expect(onHostWallpaper(root(HOST_WALLPAPER, HOST_DRAWS_WALLPAPER))).toBe(true)
    expect(onHostWallpaper(root())).toBe(false)
  })

  it('keeps an empty desk\'s words together, on Desk\'s on-wallpaper panel over Fornax\'s own picture wall, the default', () => {
    const html = renderToStaticMarkup(createElement(HintPanel, null, createElement('h2', null, 'Studio')))
    expect(html).toBe('<div class="studio-hint-panel desk-on-wallpaper"><h2>Studio</h2></div>')
  })

  it('puts the words on the panel over any picture: a host\'s wallpaper, or Fornax\'s wall, but not the neutral plain one', () => {
    expect([onPicture(true, 'neutral'), onPicture(false, 'fornax'), onPicture(false, 'neutral')]).toEqual([true, true, false])
  })
})
