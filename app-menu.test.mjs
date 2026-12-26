import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { createRequire } from 'node:module'
import { describe, expect, it, vi } from 'vitest'
import { hostMenuModel, menuAction, menuCommand, menuSeparator, SettingsCommand, setWidgetInFront, widgetMenuItems } from '@liberation-data/desk/react'
import { HELP_LINKS as PAGE_HELP_LINKS, helpMenu } from './src/studio/menus'

const require = createRequire(import.meta.url)
const { cleanMenus, accelerator, menuTemplate, appMenu, HELP_LINKS } = require('./app-menu.cjs')

const PAGE = hostMenuModel([
  // As Studio sends it: one menu, Arrange and its widgets in it, and no Window menu of its own (#267).
  { id: 'studio', label: 'Fornax4j Studio', emphasis: true, items: [
    menuAction('Models…', () => {}), menuSeparator(), menuAction('Unload Every Model', () => {}), menuSeparator(),
    menuCommand('Arrange', 'desk.window.arrange', { shortcut: 'mod+alt+a' }), menuAction('Status', () => {}, { checked: true, detail: 'In Front' }),
  ] },
], [], () => true).model

const commands = [{ label: 'Install fornax command…' }, { label: 'Uninstall fornax command' }]
const template = (platform, extra = {}) => menuTemplate({
  platform, name: 'Fornax4j Studio', menus: cleanMenus(PAGE), choose: () => {}, commands, showLog: () => {}, openLink: () => {}, ...extra,
})
const titles = t => t.map(menu => menu.label ?? menu.role)
const rows = (t, title) => t.find(menu => (menu.label ?? menu.role) === title).submenu.map(i => i.label ?? i.role ?? i.type)

describe('menuTemplate', () => {
  it.each(['linux', 'darwin'])('is one bar on %s: the app\'s and the page\'s menus together', platform => {
    expect(titles(template(platform))).toEqual(['Fornax4j Studio', 'Edit', 'View', 'Window', 'help'])
  })

  it('has every command on Linux', () => {
    const t = template('linux')
    expect(rows(t, 'Fornax4j Studio')).toEqual([
      'Models…', 'separator', 'Unload Every Model', 'separator', 'Arrange', 'Status (In Front)', 'separator',
      'Install fornax command…', 'Uninstall fornax command', 'separator', 'Show Log File', 'separator', 'quit'])
    expect(rows(t, 'Edit')).toEqual(['undo', 'redo', 'separator', 'cut', 'copy', 'paste', 'selectAll'])
    expect(rows(t, 'View')).toEqual(['reload', 'forceReload', 'toggleDevTools', 'separator', 'resetZoom', 'zoomIn', 'zoomOut', 'separator', 'togglefullscreen'])
    expect(rows(t, 'Window')).toEqual(['minimize', 'zoom', 'close'])
    expect(rows(t, 'help')).toEqual(['Fornax4j Website', 'Star Fornax4j on GitHub', 'Report an Issue…'])
  })

  it('has every command on macOS, with the system\'s own', () => {
    const t = template('darwin')
    expect(rows(t, 'Fornax4j Studio')).toEqual([
      'Models…', 'separator', 'Unload Every Model', 'separator', 'Arrange', 'Status (In Front)', 'separator',
      'Install fornax command…', 'Uninstall fornax command', 'separator', 'Show Log File in Finder', 'separator', 'Hide Fornax4j Studio', 'hideOthers', 'unhide', 'separator', 'Quit Fornax4j Studio'])
    expect(rows(t, 'Window').slice(-3)).toEqual(['minimize', 'zoom', 'front'])
  })

  it('keeps the app\'s own commands when the page has no menus: while it loads, or after it crashed', () => {
    const t = template('linux', { menus: [] })
    expect(rows(t, 'Fornax4j Studio')).toEqual(['Install fornax command…', 'Uninstall fornax command', 'separator', 'Show Log File', 'separator', 'quit'])
    expect(rows(t, 'Window')).toEqual(['minimize', 'zoom', 'close'])
  })

  it('shows no empty group when there is no fornax command to install', () => {
    const t = template('linux', { menus: [], commands: [] })
    expect(rows(t, 'Fornax4j Studio')).toEqual(['Show Log File', 'separator', 'quit'])
  })

  it('runs the app\'s commands, and sends the page\'s back by id', () => {
    const choose = vi.fn(), showLog = vi.fn(), openLink = vi.fn()
    const t = template('linux', { choose, showLog, openLink })
    const item = (title, label) => t.find(m => (m.label ?? m.role) === title).submenu.find(i => i.label === label)
    item('Fornax4j Studio', 'Models…').click()
    expect(choose).toHaveBeenCalledWith('studio:0:Models…')
    item('Fornax4j Studio', 'Show Log File').click()
    expect(showLog).toHaveBeenCalledOnce()
    item('help', 'Fornax4j Website').click()
    expect(openLink).toHaveBeenCalledWith('https://fornax4j.org')
  })

  it('gives the page\'s shortcuts a key, and leaves a check mark to the page', () => {
    const items = template('linux').find(m => m.label === 'Fornax4j Studio').submenu
    expect(items[4].accelerator).toBe('CommandOrControl+Alt+A')
    expect(items[0].type).toBeUndefined()
    const native = { checked: false }  // as Electron leaves it, having flipped it
    items[5].click(native)
    expect(items[5]).toMatchObject({ type: 'checkbox', checked: true })
    expect(native.checked).toBe(true)
  })

  it('keeps Help the right-most menu, after any other menu the page adds, and folds the page\'s own Help into it', () => {
    const page = hostMenuModel([
      { id: 'studio', label: 'Fornax4j Studio', emphasis: true, items: [menuAction('Models…', () => {})] },
      { id: 'help', label: 'Help', items: [menuAction('Studio Guide', () => {})] },
      { id: 'tools', label: 'Tools', items: [menuAction('Probe', () => {})] },
      { id: 'window', label: 'Window', items: [menuAction('Chat', () => {})] },
      { id: 'later', label: 'Later', items: [menuAction('Last of the page\'s', () => {})] },
    ], [], () => true).model
    for (const platform of ['linux', 'darwin']) {
      const t = template(platform, { menus: cleanMenus(page) })
      expect(titles(t)).toEqual(['Fornax4j Studio', 'Edit', 'View', 'Tools', 'Later', 'Window', 'help'])
      expect(t.at(-1).role).toBe('help')
      expect(rows(t, 'help')).toEqual(['Studio Guide', 'separator', 'Fornax4j Website', 'Star Fornax4j on GitHub', 'Report an Issue…'])
    }
  })

  it('has the same Help links as the page\'s own Help menu in a browser', () => {
    expect(HELP_LINKS).toEqual(PAGE_HELP_LINKS)
    expect(helpMenu().items.map(i => i.label)).toEqual(rows(template('linux'), 'help'))
  })

  it('has Desk\'s About and Settings… once, at the top of the app menu, with ⌘, bound here once, and Help still last', () => {
    // As Desk's MenuBar publishes the studio's app menu, About and Settings at its top.
    const page = hostMenuModel([{ id: 'studio', label: 'Fornax4j Studio', emphasis: true, items: [
      menuAction('About Fornax4j Studio', () => {}), menuSeparator(), menuCommand('Settings…', SettingsCommand, { shortcut: 'mod+comma' }),
      menuSeparator(), menuAction('Models…', () => {}),
    ] }], [], () => true).model
    for (const platform of ['linux', 'darwin']) {
      const t = template(platform, { menus: cleanMenus(page) })
      expect(rows(t, 'Fornax4j Studio').slice(0, 5)).toEqual(['About Fornax4j Studio', 'separator', 'Settings…', 'separator', 'Models…'])
      const all = t.flatMap(menu => menu.submenu)
      expect(all.filter(i => /^About|^Settings/.test(i.label ?? ''))).toHaveLength(2)
      const comma = all.filter(i => i.accelerator?.endsWith('+,'))
      expect(comma.map(i => i.label)).toEqual(['Settings…'])
      expect(comma[0].registerAccelerator).toBeUndefined()
      expect(t.at(-1).role).toBe('help')
    }
  })

  it('shows a shortcut the page binds itself without binding it again (desk\'s showOnly)', () => {
    const page = hostMenuModel([{ id: 'm', label: 'M', items: [
      menuAction('Shown', () => {}, { shortcut: 'mod+k' }), menuCommand('Bound', 'x.bound', { shortcut: 'mod+j' }),
    ] }], [], () => true).model
    const [shown, bound] = template('linux', { menus: cleanMenus(page) }).find(m => m.label === 'M').submenu
    expect(shown).toMatchObject({ accelerator: 'CommandOrControl+K', registerAccelerator: false })
    expect(bound.accelerator).toBe('CommandOrControl+J')
    expect(bound.registerAccelerator).toBeUndefined()
  })

  it('mirrors the page\'s "Widgets in front" ticks, as the page has them', () => {
    const memory = { id: 'memory', label: 'Memory', content: null }
    const store = new Map()
    vi.stubGlobal('localStorage', { getItem: k => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v), removeItem: k => void store.delete(k) })
    try {
      const window = () => {
        const page = hostMenuModel([{ id: 'window', label: 'Window', items: () => [menuAction('Chat', () => {}), menuSeparator(), ...widgetMenuItems([memory])] }], [], () => true).model
        return template('linux', { menus: cleanMenus(page) }).find(m => m.label === 'Window').submenu
      }
      expect(window().map(i => i.label ?? i.role ?? i.type).slice(0, 4)).toEqual(['Chat', 'separator', 'Widgets in front', 'Memory'])
      expect(window()[2]).toEqual({ label: 'Widgets in front', enabled: false })
      expect(window()[3]).toMatchObject({ type: 'checkbox', checked: false })
      setWidgetInFront('memory', true)
      expect(window()[3]).toMatchObject({ type: 'checkbox', checked: true })
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('shows a label as it is, & and all, and greys out what can\'t be chosen', () => {
    const menus = cleanMenus([{ id: 'm', label: 'A & B', items: [{ type: 'header', label: 'R&D' }, { type: 'item', id: 'x', label: 'Cut & paste', enabled: false }] }])
    const menu = template('linux', { menus }).find(m => m.label === 'A && B')
    expect(menu.submenu[0]).toEqual({ label: 'R&&D', enabled: false })
    expect(menu.submenu[1]).toMatchObject({ label: 'Cut && paste', enabled: false })
  })
})

describe('accelerator', () => {
  it('is Electron\'s spelling of desk\'s', () => {
    expect(accelerator('mod+k')).toBe('CommandOrControl+K')
    expect(accelerator('mod+shift+comma')).toBe('CommandOrControl+Shift+,')
    expect(accelerator('mod+backquote')).toBe('CommandOrControl+`')
    expect(accelerator('mod+arrowleft')).toBe('CommandOrControl+Left')
  })
  it('leaves the page the ones it binds itself, and any Electron would choke on', () => {
    for (const s of ['alt+]', 'f5', '', 'mod+', 'mod+nonsense', 'hyper+mod+k', 'mod+constructor', 'constructor+mod+k']) expect(accelerator(s), s).toBeNull()
  })
})

describe('cleanMenus', () => {
  it('takes nothing but menus', () => {
    for (const bad of [null, undefined, 'x', 7, {}, [null], [{}], [{ id: 'a' }]]) expect(cleanMenus(bad)).toEqual([])
    const [menu] = cleanMenus([{ id: 'a', label: 'A', items: [null, 7, { type: 'item', label: 'no id' }, { type: 'role', role: 'quit', label: 'x', id: 'y' },
      { type: 'item', id: 'ok', label: 'OK', role: 'quit', click: 'x', accelerator: 'Nope' }] }])
    expect(menu.items).toEqual([{ type: 'item', id: 'ok', label: 'OK', detail: '', shortcut: '', enabled: true }])
    expect(cleanMenus([{ id: 'a', label: 'A', items: 'x' }])[0].items).toEqual([])
  })
  it('bounds them', () => {
    const items = Array.from({ length: 5000 }, (_, i) => ({ type: 'item', id: `${i}`, label: 'x'.repeat(9999) }))
    const menus = cleanMenus(Array.from({ length: 500 }, (_, i) => ({ id: `${i}`, label: 'm', items })))
    expect(menus.length).toBe(12)
    expect(menus[0].items.length).toBe(200)
    expect(menus[0].items[0].label.length).toBe(200)
  })
})

describe('appMenu', () => {
  const start = () => {
    const ipcMain = new EventEmitter()
    const bars = []
    const Menu = { buildFromTemplate: t => t, setApplicationMenu: m => bars.push(m) }
    const bar = appMenu({ Menu, ipcMain, fromStudio: e => e.ours, platform: 'linux', name: 'Fornax4j Studio', commands: () => commands, showLog: () => {}, openLink: () => {} })
    const page = Object.assign(new EventEmitter(), { sent: [], send: (...args) => page.sent.push(args), isDestroyed: () => false })
    bar.watch(page)
    bar.set()
    return { bar, bars, page, publish: (menus, ours = true) => ipcMain.emit('studio:menus', { ours, sender: page }, menus) }
  }

  it('shows what the page publishes, once, and tells it what was chosen', () => {
    const { bars, page, publish } = start()
    publish(PAGE)
    publish(structuredClone(PAGE))
    expect(bars.length).toBe(2)
    expect(rows(bars[1], 'Fornax4j Studio')).toContain('Models…')
    bars[1][0].submenu[0].click()
    expect(page.sent).toEqual([['studio:menu-chosen', 'studio:0:Models…']])
    page.isDestroyed = () => true
    bars[1][0].submenu[0].click()
    expect(page.sent.length).toBe(1)
  })

  it('takes nothing from any other page', () => {
    const { bars, publish } = start()
    publish(PAGE, false)
    expect(bars.length).toBe(1)
  })

  it('keeps a page\'s menus when another page closes', () => {
    const { bar, bars, publish } = start()
    const other = new EventEmitter()
    bar.watch(other)
    publish(PAGE)
    other.emit('destroyed')
    expect(bars.length).toBe(2)
  })

  it.each([
    ['reloads', page => page.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })],
    ['crashes', page => page.emit('render-process-gone')],
    ['closes', page => page.emit('destroyed')],
  ])('drops the page\'s menus when it %s', (_, go) => {
    const { bars, page, publish } = start()
    publish(PAGE)
    go(page)
    expect(rows(bars.at(-1), 'Fornax4j Studio')).not.toContain('Models…')
    publish(PAGE)
    expect(rows(bars.at(-1), 'Fornax4j Studio')).toContain('Models…')
  })

  it('keeps them through a frame\'s or an in-page navigation', () => {
    const { bars, page, publish } = start()
    publish(PAGE)
    page.emit('did-start-navigation', { isMainFrame: false, isSameDocument: false })
    page.emit('did-start-navigation', { isMainFrame: true, isSameDocument: true })
    expect(bars.length).toBe(2)
  })
})

describe('the preload\'s menus', () => {
  it('cross as data, and only an id comes back', () => {
    const ipcRenderer = Object.assign(new EventEmitter(), { send: vi.fn(), invoke: vi.fn() })
    let lent
    vm.runInNewContext(fs.readFileSync(path.join(import.meta.dirname, 'preload.cjs'), 'utf8'), {
      require: () => ({ contextBridge: { exposeInMainWorld: (_, api) => { lent = api } }, ipcRenderer }), process,
    })
    lent.menus.publish(PAGE)
    expect(ipcRenderer.send).toHaveBeenCalledWith('studio:menus', PAGE)
    const heard = vi.fn()
    const stop = lent.menus.onSelect(heard)
    ipcRenderer.emit('studio:menu-chosen', { sender: ipcRenderer }, 'studio:0:Models…')
    expect(heard.mock.calls).toEqual([['studio:0:Models…']])
    stop()
    ipcRenderer.emit('studio:menu-chosen', {}, 'again')
    expect(heard).toHaveBeenCalledOnce()
  })
})

describe('the packaged app', () => {
  it('ships every file of its own that main.cjs and preload.cjs need', () => {
    const { build } = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'package.json'), 'utf8'))
    for (const file of ['main.cjs', 'preload.cjs']) {
      const needed = [...fs.readFileSync(path.join(import.meta.dirname, file), 'utf8').matchAll(/require\('\.\/([^']+)'\)/g)].map(m => m[1])
      for (const f of [file, ...needed]) expect(build.files, f).toContain(f)
    }
  })
  it('makes apt and dnf install the libraries the binary links that a minimal system lacks (fornax-studio#355)', () => {
    // electron-builder's own lists name neither the sound nor the GBM library, and a minimal Ubuntu has no libasound.so.2.
    const { deb, rpm } = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'package.json'), 'utf8')).build
    expect(deb.depends).toEqual(expect.arrayContaining(['libasound2t64 | libasound2', 'libgbm1']))
    expect(rpm.depends).toEqual(expect.arrayContaining(['alsa-lib', 'mesa-libgbm']))
  })
  it.each(['deb', 'rpm'])("keeps the whole %s list electron-builder would use, since a depends list replaces it", target => {
    // An electron-builder update may change its own list; then this fails, and package.json takes the new one.
    const own = require('app-builder-lib/out/targets/FpmTarget.js').default.prototype.getDefaultDepends(target)
    const { build } = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'package.json'), 'utf8'))
    expect(own.length).toBeGreaterThan(0)
    expect(build[target].depends).toEqual(expect.arrayContaining(own))
  })
  it('has the icon About shows, the app\'s own, among the files the page\'s server serves', () => {
    const at = file => fs.readFileSync(path.join(import.meta.dirname, file), 'utf8')
    expect(at('src/studio/App.tsx')).toContain('src="/icon.svg"')
    expect(at('public/icon.svg')).toBe(at('build/icon.svg'))
  })
  it('shows people "Fornax4j Studio", and keeps the internal names that place installs and settings', () => {
    const at = file => fs.readFileSync(path.join(import.meta.dirname, file), 'utf8')
    const pkg = JSON.parse(at('package.json'))
    expect([pkg.name, pkg.productName, pkg.build.productName, pkg.build.appId])
      .toEqual(['fornax-studio', 'Fornax Studio', 'Fornax Studio', 'org.liberationdata.fornax.studio'])
    expect(at('main.cjs')).toContain("app.setName('Fornax Studio');")
    expect(pkg.build.linux.desktop.entry.Name).toBe('Fornax4j Studio')
    expect(pkg.build.mac.extendInfo.CFBundleDisplayName).toBe('Fornax4j Studio')
    expect(at('main.cjs')).toContain("const DISPLAY_NAME = 'Fornax4j Studio';")
    expect(at('src/studio/aboutText.ts')).toContain("export const STUDIO_NAME = 'Fornax4j Studio'")
    // Electron names the window, and labels Hide and Quit, with app.name unless told otherwise.
    expect(at('main.cjs')).toMatch(/new BrowserWindow\(\{[^}]*title: DISPLAY_NAME/)
    expect(at('main.cjs')).toContain('name: DISPLAY_NAME')
  })
})
