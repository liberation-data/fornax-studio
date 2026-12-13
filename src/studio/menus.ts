import { DeskCommands } from '@liberation-data/desk'
import type { Desk } from '@liberation-data/desk'
import { menuAction, menuCommand, menuHeader, menuSeparator, widgetMenuItems, windowMenuItems } from '@liberation-data/desk/react'
import type { Menu, MenuItem, Widget } from '@liberation-data/desk/react'
import { STUDIO_NAME } from './aboutText'
import { shownWhen } from './hosted'

/** The windows the Window menu opens, in its order. */
const WINDOWS = ['models', 'chat', 'image', 'song', 'video', 'inspect', 'transcribe', 'logs', 'memory']

const STAR_LINK = { label: 'Star Fornax4j on GitHub', url: 'https://github.com/liberation-data/fornax4j' }

/**
 * Help's links, as the desktop app's own Help menu has them (app-menu.cjs; a test holds the two the same). Stars all go to the
 * library's repo, so the one count people see on GitHub and fornax4j.org grows.
 */
export const HELP_LINKS: readonly { label: string; url: string }[] = [
  { label: 'Fornax4j Website', url: 'https://fornax4j.org' },
  STAR_LINK,
  { label: 'Report an Issue…', url: 'https://github.com/liberation-data/fornax-studio/issues/new' },
]

/** Help's links where Studio runs: hosted, in someone else's workspace, without the star, as Studio promotes nothing there (#269). */
export const helpLinks = (hosted: boolean): readonly { label: string; url: string }[] => (hosted ? HELP_LINKS.filter(link => link !== STAR_LINK) : HELP_LINKS)

const openLink = (url: string) => void window.open(url, '_blank', 'noopener,noreferrer')

const helpItems = (open: (url: string) => void = openLink, hosted = false): MenuItem[] =>
  helpLinks(hosted).map(({ label, url }) => menuAction(label, () => open(url)))

/** The page's Help menu, for the bar it draws in a browser; the desktop app has its own. */
export const helpMenu = (open: (url: string) => void = openLink): Menu => ({ id: 'help', label: 'Help', items: helpItems(open) })

/** The menus with Help after all of them, whatever they are: Help is always the right-most menu. */
export const withHelp = (menus: readonly Menu[], help: Menu = helpMenu()): Menu[] => [...menus.filter(menu => menu.id !== 'help'), help]

export interface StudioMenuDeps {
  readonly desk: Desk
  readonly title: (id: string) => string
  readonly refresh: () => void
  readonly widgets: readonly Widget[]
  /** In a Desk host: no Memory, no unloading every model at once (the host's server is shared), and only the windows hosted Studio has. */
  readonly hosted?: boolean
  /**
   * Whether the models are a server's: then no unloading every model at once either, as other clients of that server may
   * be using them; a model is unloaded by name, from its detail in Models.
   */
  readonly onServer?: boolean
}

/**
 * The studio's own menus: its app menu and Window. Desk puts "About Fornax4j Studio" and "Settings…" at the top of the app
 * menu (the one with emphasis), from the app's declaration. Help is added by the bar that draws them (StudioMenuBar), after any others.
 * Hosted, the app menu is the only one, holding Window's items and Help's links.
 */
export function studioMenus({ desk, title, refresh, widgets, hosted = false, onServer = false }: StudioMenuDeps): Menu[] {
  // A separator only before a section with something in it: hosted, Help's header follows, and no two may meet.
  const windowItems = (): MenuItem[] => windowSections(windowMenuItems(desk.getState(), id => desk.focus(id), title))
  const windowSections = (open: MenuItem[]): MenuItem[] => [
    ...WINDOWS.filter(shownWhen(hosted)).map(id => menuAction(title(id), () => desk.open(id))),
    menuSeparator(),
    menuCommand('Arrange', DeskCommands.arrange, { shortcut: 'mod+alt+a' }),
    ...(open.length ? [menuSeparator(), ...open] : []),
    // Desk's "Widgets in front": a tick keeps a widget in front of the windows, else it is behind them (Desk's default). Desk
    // keeps the choice in this browser's storage, as Studio keeps its theme; none while there is no widget.
    ...(widgets.length ? [menuSeparator(), ...widgetMenuItems(widgets)] : []),
  ]
  // Hosted, the host's bar leaves out an app's menu named like one of its own (Desk's shownMenus), and a host's bar has its
  // own Window and Help. So Studio sends one menu, its app menu, which no host's shares a name with: Window's items and
  // Help's links go in it, under headers (#114).
  if (hosted) {
    return [{ id: 'studio', label: STUDIO_NAME, emphasis: true, items: () => [
      menuAction('Reload the Cache', refresh),
      menuSeparator(),
      menuHeader('Window'),
      ...windowItems(),
      menuSeparator(),
      menuHeader('Help'),
      ...helpItems(openLink, true),
    ] }]
  }
  return [
    { id: 'studio', label: STUDIO_NAME, emphasis: true, items: [
      menuAction('Models…', () => desk.open('models')),
      menuAction('Memory…', () => desk.open('memory')),
      menuAction('Reload the Cache', refresh),
      ...(onServer ? [] : [
        menuSeparator(),
        menuAction('Unload Every Model', () => void fetch('/api/models/unload', { method: 'POST', body: JSON.stringify({ id: '*' }) }).then(refresh)),
      ]),
    ] },
    { id: 'window', label: 'Window', items: windowItems },
  ]
}
