import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDesk } from '@liberation-data/desk'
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
    expect(list.map(i => ('label' in i ? i.label : i.type))).toEqual(['Fornax Website', 'Star Fornax on GitHub', 'Report an Issue…'])
    for (const item of list) if (item.type === 'action') item.onSelect()
    expect(open.mock.calls.map(([url]) => url)).toEqual(HELP_LINKS.map(link => link.url))
  })
})
