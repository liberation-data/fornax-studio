import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { createRequire } from 'node:module'
import { describe, expect, it, vi } from 'vitest'
import { hostMenuModel, menuAction, menuCommand, menuSeparator } from '@liberation-data/desk/react'

const require = createRequire(import.meta.url)
const { cleanMenus, accelerator, menuTemplate, appMenu } = require('./app-menu.cjs')

const PAGE = hostMenuModel([
  { id: 'studio', label: 'Fornax4j Studio', emphasis: true, items: [menuAction('Models…', () => {}), menuSeparator(), menuAction('Unload Every Model', () => {})] },
  { id: 'window', label: 'Window', items: [menuAction('Chat', () => {}), menuCommand('Arrange', 'desk.window.arrange', { shortcut: 'mod+alt+a' }), menuAction('Image', () => {}, { checked: true, detail: 'Minimized' })] },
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
      'Models…', 'separator', 'Unload Every Model', 'separator', 'Install fornax command…', 'Uninstall fornax command', 'separator',
      'Show Log File', 'separator', 'quit'])
    expect(rows(t, 'Edit')).toEqual(['undo', 'redo', 'separator', 'cut', 'copy', 'paste', 'selectAll'])
    expect(rows(t, 'View')).toEqual(['reload', 'forceReload', 'toggleDevTools', 'separator', 'resetZoom', 'zoomIn', 'zoomOut', 'separator', 'togglefullscreen'])
    expect(rows(t, 'Window')).toEqual(['Chat', 'Arrange', 'Image (Minimized)', 'separator', 'minimize', 'zoom', 'close'])
    expect(rows(t, 'help')).toEqual(['Fornax Website', 'Star Fornax on GitHub', 'Report an Issue…'])
  })

  it('has every command on macOS, with the system\'s own', () => {
    const t = template('darwin')
    expect(rows(t, 'Fornax4j Studio')).toEqual([
      'Models…', 'separator', 'Unload Every Model', 'separator', 'Install fornax command…', 'Uninstall fornax command', 'separator',
      'Show Log File in Finder', 'separator', 'Hide Fornax4j Studio', 'hideOthers', 'unhide', 'separator', 'Quit Fornax4j Studio'])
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
    item('help', 'Fornax Website').click()
    expect(openLink).toHaveBeenCalledWith('https://fornax4j.org')
  })

  it('gives the page\'s shortcuts a key, and leaves a check mark to the page', () => {
    const items = template('linux').find(m => m.label === 'Window').submenu
    expect(items[1].accelerator).toBe('CommandOrControl+Alt+A')
    expect(items[0].type).toBeUndefined()
    const native = { checked: false }  // as Electron leaves it, having flipped it
    items[2].click(native)
    expect(items[2]).toMatchObject({ type: 'checkbox', checked: true })
    expect(native.checked).toBe(true)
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
  it('has the icon About shows, the app\'s own, among the files the page\'s server serves', () => {
    const at = file => fs.readFileSync(path.join(import.meta.dirname, file), 'utf8')
    expect(at('src/studio/About.tsx')).toContain('src="/icon.svg"')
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
