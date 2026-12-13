import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDesk, shownMenus } from '@liberation-data/desk'
import type { HostMenu } from '@liberation-data/desk'
import { hostMenuModel, isWidgetInFront } from '@liberation-data/desk/react'
import type { Menu, MenuItem, Widget } from '@liberation-data/desk/react'
import { HELP_LINKS, helpMenu, studioMenus, withHelp } from './menus'

const status: Widget = { id: 'status', label: 'Status', content: null, onSelect: () => {} }
const menus = (widgets: readonly Widget[] = [status]) =>
  studioMenus({ desk: createDesk(), title: id => id, refresh: () => {}, widgets })
const items = (menu: Menu): readonly MenuItem[] => (typeof menu.items === 'function' ? menu.items() : menu.items)
const windowMenu = (widgets?: readonly Widget[]) => items(menus(widgets).find(m => m.id === 'window')!)
const labelled = (list: readonly MenuItem[], label: string) => list.find(i => 'label' in i && i.label === label)
const tick = (list: readonly MenuItem[], label: string) => {
  const item = labelled(list, label)
  if (item?.type !== 'action') throw new Error(`no ${label}`)
  return item
}
const checked = (item: MenuItem) => (item.type === 'action' && typeof item.checked === 'function' ? item.checked() : item.type === 'action' ? item.checked : undefined)

// A browser's storage, which outlives the page: Desk keeps the choice there, as Studio keeps its theme.
let storage: Map<string, string>
beforeEach(() => {
  storage = new Map()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => void storage.set(k, v), removeItem: (k: string) => void storage.delete(k),
  })
})
afterEach(() => vi.unstubAllGlobals())

describe('the Window menu\'s widgets', () => {
  it('lists each widget under "Widgets in front", unticked: behind the windows, as Desk has them', () => {
    const list = windowMenu()
    const at = list.findIndex(i => i.type === 'header' && i.label === 'Widgets in front')
    expect(at).toBeGreaterThan(0)
    expect(list[at - 1]?.type).toBe('separator')
    expect(list.slice(at + 1).map(i => ('label' in i ? i.label : i.type))).toEqual(['Status'])
    expect(checked(tick(list.slice(at), 'Status'))).toBe(false)
  })

  it('ticks a widget when it is chosen, keeping it in front, and unticks it when chosen again', () => {
    const statusItem = () => tick(windowMenu().slice(windowMenu().findIndex(i => i.type === 'header')), 'Status')
    statusItem().onSelect()
    expect(isWidgetInFront('status')).toBe(true)
    expect(checked(statusItem())).toBe(true)
    statusItem().onSelect()
    expect(isWidgetInFront('status')).toBe(false)
    expect(checked(statusItem())).toBe(false)
  })

  it('keeps the choice in the browser\'s storage, so it is still ticked after a reload', () => {
    tick(windowMenu().slice(windowMenu().findIndex(i => i.type === 'header')), 'Status').onSelect()
    expect(storage.get('desk.widgets.status')).toBe('front')
    // A fresh page reads the same storage.
    const again = windowMenu()
    expect(checked(tick(again.slice(again.findIndex(i => i.type === 'header')), 'Status'))).toBe(true)
    storage.delete('desk.widgets.status')
    const cleared = windowMenu()
    expect(checked(tick(cleared.slice(cleared.findIndex(i => i.type === 'header')), 'Status'))).toBe(false)
  })

  it('crosses to the desktop app\'s menu bar as a checkbox, ticked as the page has it', () => {
    storage.set('desk.widgets.status', 'front')
    const published = hostMenuModel(menus(), [], () => true).model
    const window = published.find(m => m.id === 'window')!
    expect(window.items.find(i => i.type === 'item' && i.label === 'Status' && i.checked !== undefined)).toMatchObject({ checked: true })
  })

  it('has no widget section while there is no widget', () => {
    expect(windowMenu([]).some(i => i.type === 'header')).toBe(false)
  })
})

describe('the Window menu\'s separators', () => {
  const kinds = (open: boolean, widgets: readonly Widget[]) => {
    const desk = createDesk()
    if (open) desk.open('chat')
    return items(studioMenus({ desk, title: id => id, refresh: () => {}, widgets }).find(m => m.id === 'window')!).map(i => i.type)
  }
  it('has a separator only before a section with something in it, so never two together nor one last', () => {
    expect(kinds(false, []).slice(-2)).toEqual(['separator', 'command'])
    expect(kinds(false, []).at(-1)).not.toBe('separator')
    for (const [open, widgets] of [[false, [status]], [true, []], [true, [status]]] as const) {
      const list = kinds(open, widgets)
      expect(list.some((kind, i) => kind === 'separator' && list[i + 1] === 'separator')).toBe(false)
      expect(list.at(-1)).not.toBe('separator')
    }
  })

  it('gives the host Arrange with its shortcut, as the Window menu did', () => {
    const window = hostMenuModel(menus(), [], () => true).model.find(m => m.id === 'window')!
    expect(window.items.find(i => i.type === 'item' && i.label === 'Arrange')).toMatchObject({ shortcut: 'mod+alt+a' })
    const hosted = hostMenuModel(studioMenus({ desk: createDesk(), title: id => id, refresh: () => {}, widgets: [], hosted: true }), [], () => true).model
    expect(hosted[0]!.items.find(i => i.type === 'item' && i.label === 'Arrange')).toMatchObject({ shortcut: 'mod+alt+a' })
  })
})

describe('the app menu', () => {
  it('leaves About and Settings to Desk, which puts them at its top from the app\'s declaration', () => {
    const app = menus().find(m => m.emphasis)!
    expect(app.id).toBe('studio')
    const labels = items(app).map(i => ('label' in i ? i.label : i.type))
    expect(labels.filter(label => /About|Settings/.test(label))).toEqual([])
    expect(labels[0]).toBe('Models…')
  })
})

describe('Unload Every Model', () => {
  const labels = (deps: { hosted?: boolean; onServer?: boolean }) =>
    items(studioMenus({ desk: createDesk(), title: id => id, refresh: () => {}, widgets: [], ...deps }).find(m => m.emphasis)!)
      .map(i => ('label' in i ? i.label : i.type))
  it('is in the app menu for this computer\'s models, and not for a server\'s, whose other clients may be using them, nor hosted', () => {
    expect(labels({})).toContain('Unload Every Model')
    expect(labels({ onServer: true })).not.toContain('Unload Every Model')
    expect(labels({ hosted: true })).not.toContain('Unload Every Model')
  })
})

describe('Help', () => {
  it('is the last menu, after the studio\'s and any other added after them', () => {
    const extra: Menu = { id: 'tools', label: 'Tools', items: [] }
    expect(withHelp([...menus(), extra]).map(m => m.id)).toEqual(['studio', 'window', 'tools', 'help'])
    // One Help, and last, even when one is given among the others.
    expect(withHelp([{ id: 'help', label: 'Help', items: [] }, ...menus(), extra]).map(m => m.id)).toEqual(['studio', 'window', 'tools', 'help'])
  })

  it('has the desktop app\'s Help items, each opening its page', () => {
    const open = vi.fn()
    const list = items(helpMenu(open))
    expect(list.map(i => ('label' in i ? i.label : i.type))).toEqual(['Fornax4j Website', 'Star Fornax4j on GitHub', 'Report an Issue…'])
    for (const item of list) if (item.type === 'action') item.onSelect()
    expect(open.mock.calls.map(([url]) => url)).toEqual(HELP_LINKS.map(link => link.url))
  })
})

describe('hosted, under a host whose bar has its own Window and Help (#114)', () => {
  // A host's bar built from a desktop's standard menus, as a Desk host's is: its app menu, then File to Help.
  const hostBar: HostMenu[] = ['Embabel Worlds', 'File', 'Edit', 'View', 'Window', 'Help']
    .map((label, i) => ({ id: `h${i}`, label, ...(i === 0 ? { primary: true } : {}), items: [{ type: 'item', id: `h${i}:0`, label: 'Probe' }] }))
  const onHostBar = (studio: readonly Menu[]) => {
    const chrome = { menus: hostMenuModel(studio, [], () => true).model, dock: [], settings: [], about: null }
    return shownMenus({ studio: chrome }, { workspaces: [{ id: 'host', title: 'Host', primary: true }, { id: 'studio', title: 'Fornax4j Studio' }], current: 'studio', hostMenus: hostBar }).app
  }
  const itemLabels = (menu: HostMenu) => menu.items.flatMap(i => (i.type === 'item' && i.label ? [i.label] : []))

  it('would lose Window and Help if Studio sent them as menus of their own: the host\'s bar leaves them out for its own', () => {
    const shown = onHostBar(withHelp(menus()))
    expect(shown.map(m => m.name)).toEqual(['Fornax4j Studio'])
  })

  it('sends one menu, its app menu, which the host\'s bar shows with every window, Arrange, the widgets and Help\'s links', () => {
    const studio = studioMenus({ desk: createDesk(), title: id => id, refresh: () => {}, widgets: [status], hosted: true })
    expect(studio.map(m => m.id)).toEqual(['studio'])
    const shown = onHostBar(studio)
    expect(shown.map(m => m.name)).toEqual(['Fornax4j Studio'])
    const labels = itemLabels(shown[0]!.menu)
    for (const window of ['models', 'chat', 'image', 'inspect', 'transcribe', 'logs']) expect(labels).toContain(window)
    expect(labels).toEqual(expect.arrayContaining(['Reload the Cache', 'Arrange', 'Status', 'Fornax4j Website', 'Report an Issue…']))
    // In someone else's workspace Studio promotes nothing (#269).
    expect(labels).not.toContain('Star Fornax4j on GitHub')
    expect(shown[0]!.menu.items.filter(i => i.type === 'header').map(i => i.label)).toEqual(['Window', 'Widgets in front', 'Help'])
  })

  it('has no two separators together, none first and none last, with no window open and no widget, or with both', () => {
    const runs = (desk: ReturnType<typeof createDesk>, widgets: readonly Widget[]) => {
      const kinds = items(studioMenus({ desk, title: id => id, refresh: () => {}, widgets, hosted: true })[0]!).map(i => i.type)
      expect(kinds[0]).not.toBe('separator')
      expect(kinds.at(-1)).not.toBe('separator')
      expect(kinds.some((kind, i) => kind === 'separator' && kinds[i + 1] === 'separator')).toBe(false)
    }
    runs(createDesk(), [])
    runs(createDesk(), [status])
    const open = createDesk()
    open.open('chat')
    runs(open, [status])
  })

  it('opens a window and a Help link from the app menu', () => {
    const desk = createDesk()
    const opened: string[] = []
    vi.spyOn(desk, 'open').mockImplementation(id => void opened.push(String(id)))
    const app = studioMenus({ desk, title: id => id, refresh: () => {}, widgets: [], hosted: true })[0]!
    tick(items(app), 'chat').onSelect()
    expect(opened).toEqual(['chat'])
    const open = vi.fn()
    vi.stubGlobal('window', { open })
    tick(items(app), 'Report an Issue…').onSelect()
    expect(open).toHaveBeenCalledWith(HELP_LINKS[2]!.url, '_blank', 'noopener,noreferrer')
  })
})
