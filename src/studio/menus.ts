import { DeskCommands } from '@liberation-data/desk'
import type { Desk } from '@liberation-data/desk'
import { menuAction, menuCommand, menuHeader, menuSeparator, widgetMenuItems } from '@liberation-data/desk/react'
import type { Menu, MenuItem, Widget } from '@liberation-data/desk/react'
import { STUDIO_NAME } from './aboutText'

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

/** About's links: the website, and the source of Studio itself (#317). Help's menu keeps its own. */
export const ABOUT_LINKS: readonly { label: string; url: string }[] = [
  { label: 'Website', url: 'https://fornax4j.org' },
  { label: 'Source code', url: 'https://github.com/liberation-data/fornax-studio' },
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
  readonly refresh: () => void
  readonly widgets: readonly Widget[]
  /** In a Desk host: no Memory, and no unloading every model at once (the host's server is shared). */
  readonly hosted?: boolean
  /**
   * Whether the models are a server's: then no unloading every model at once either, as other clients of that server may
   * be using them; a model is unloaded by name, from its detail in Models.
   */
  readonly onServer?: boolean
}

/**
 * The studio's one menu, its app menu (#267). Desk puts "About Fornax4j Studio" and "Settings…" at its top (the one with
 * emphasis), from the app's declaration. Its windows open from the dock, so there is no Window menu of Studio's: the
 * desktop app keeps its own, the system's (app-menu.cjs), and a host's bar has its own. Arrange (⌘⌥A) and "Widgets in
 * front" are here. Help is added by the bar that draws them (StudioMenuBar); hosted, its links are at this menu's foot, as a
 * host's bar leaves out an app's menu named like one of its own (Desk's shownMenus, #114).
 */
export function studioMenus({ desk, refresh, widgets, hosted = false, onServer = false }: StudioMenuDeps): Menu[] {
  // A separator only before a section with something in it, so no two meet.
  const arrange: MenuItem[] = [
    menuSeparator(),
    menuCommand('Arrange', DeskCommands.arrange, { shortcut: 'mod+alt+a' }),
    // Desk's "Widgets in front": a tick keeps a widget in front of the windows, else it is behind them (Desk's default). Desk
    // keeps the choice in this browser's storage, as Studio keeps its theme; none while there is no widget.
    ...(widgets.length ? [menuSeparator(), ...widgetMenuItems(widgets)] : []),
  ]
  if (hosted) {
    return [{ id: 'studio', label: STUDIO_NAME, emphasis: true, items: [
      menuAction('Reload the Cache', refresh),
      ...arrange,
      menuSeparator(),
      menuHeader('Help'),
      ...helpItems(openLink, true),
    ] }]
  }
  return [{ id: 'studio', label: STUDIO_NAME, emphasis: true, items: [
    menuAction('Models…', () => desk.open('models')),
    menuAction('Memory…', () => desk.open('memory')),
    menuAction('Reload the Cache', refresh),
    ...(onServer ? [] : [
      menuSeparator(),
      menuAction('Unload Every Model', () => void fetch('/api/models/unload', { method: 'POST', body: JSON.stringify({ id: '*' }) }).then(refresh)),
    ]),
    ...arrange,
  ] }]
}
