import { DeskCommands } from '@liberation-data/desk'
import type { Desk } from '@liberation-data/desk'
import { menuAction, menuCommand, menuSeparator, widgetMenuItems, windowMenuItems } from '@liberation-data/desk/react'
import type { Menu, Widget } from '@liberation-data/desk/react'
import { STUDIO_NAME } from './aboutText'

export const OPEN_SETTINGS = 'studio.settings'

/** The windows the Window menu opens, in its order. */
const WINDOWS = ['models', 'chat', 'image', 'song', 'video', 'inspect', 'transcribe', 'logs', 'memory']

/**
 * Help's links, as the desktop app's own Help menu has them (app-menu.cjs; a test holds the two the same). Stars all go to the
 * library's repo, so the one count people see on GitHub and fornax4j.org grows.
 */
export const HELP_LINKS: readonly { label: string; url: string }[] = [
  { label: 'Fornax Website', url: 'https://fornax4j.org' },
  { label: 'Star Fornax on GitHub', url: 'https://github.com/liberation-data/fornax4j' },
  { label: 'Report an Issue…', url: 'https://github.com/liberation-data/fornax-studio/issues/new' },
]

const openLink = (url: string) => void window.open(url, '_blank', 'noopener,noreferrer')

/** The page's Help menu, for the bar it draws in a browser; the desktop app has its own. */
export const helpMenu = (open: (url: string) => void = openLink): Menu => ({
  id: 'help', label: 'Help', items: HELP_LINKS.map(({ label, url }) => menuAction(label, () => open(url))),
})

/** The menus with Help after all of them, whatever they are: Help is always the right-most menu. */
export const withHelp = (menus: readonly Menu[], help: Menu = helpMenu()): Menu[] => [...menus.filter(menu => menu.id !== 'help'), help]

export interface StudioMenuDeps {
  readonly desk: Desk
  readonly title: (id: string) => string
  /** Opens a panel (Settings, About), which has one size. */
  readonly openPanel: (id: string) => void
  readonly refresh: () => void
  readonly widgets: readonly Widget[]
}

/** The studio's own menus: its app menu and Window. Help is added by the bar that draws them (StudioMenuBar), after any others. */
export function studioMenus({ desk, title, openPanel, refresh, widgets }: StudioMenuDeps): Menu[] {
  return [
    { id: 'studio', label: STUDIO_NAME, emphasis: true, items: [
        menuAction(`About ${STUDIO_NAME}`, () => openPanel('about')),
        menuSeparator(),
        menuAction('Models…', () => desk.open('models')),
        menuAction('Memory…', () => desk.open('memory')),
        menuAction('Reload the Cache', refresh),
        menuSeparator(),
        menuAction('Unload Every Model', () => void fetch('/api/models/unload', { method: 'POST', body: JSON.stringify({ id: '*' }) }).then(refresh)),
        menuSeparator(),
        menuCommand('Settings…', OPEN_SETTINGS, { shortcut: 'mod+comma' }),
      ] },
    { id: 'window', label: 'Window', items: () => [
        ...WINDOWS.map(id => menuAction(title(id), () => desk.open(id))),
        menuSeparator(),
        menuCommand('Arrange', DeskCommands.arrange, { shortcut: 'mod+alt+a' }),
        menuSeparator(),
        ...windowMenuItems(desk.getState(), id => desk.focus(id), title),
        // Desk's "Widgets in front": a tick keeps a widget in front of the windows, else it is behind them (Desk's default). Desk
        // keeps the choice in this browser's storage, as Studio keeps its theme; none while there is no widget.
        ...(widgets.length ? [menuSeparator(), ...widgetMenuItems(widgets)] : []),
      ] },
  ]
}
