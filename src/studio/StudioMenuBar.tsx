import { useMemo } from 'react'
import { MenuBar } from '@liberation-data/desk/react'
import type { Menu, MenuHost } from '@liberation-data/desk/react'
import { withHelp } from './menus'

/** The desktop app's menu bar, which the preload lends; undefined in a browser, where desk draws one in the page. */
export function menuHost(): MenuHost | undefined {
  const host = typeof window === 'undefined' ? undefined : window.studioNative?.menus
  return typeof host?.publish === 'function' && typeof host.onSelect === 'function' ? host : undefined
}

/**
 * The studio's menus: in the desktop app's menu bar, where nothing is drawn in the page, else in a bar across the page's top.
 * Help is the right-most menu in both: the desktop app puts its own last (app-menu.cjs); the page's bar gets one, after all the rest.
 * Hosted, the bar adds no Help: the host's bar would leave it out for its own Help's name, so studioMenus puts its links in the app menu.
 */
export function StudioMenuBar({ menus, hosted = false }: { menus: readonly Menu[]; hosted?: boolean }) {
  const host = menuHost()
  const drawn = useMemo(() => (hosted ? [...menus] : withHelp(menus)), [menus, hosted])
  if (host) return <MenuBar menus={menus} host={host} />
  return <MenuBar menus={drawn} leading={<span className="studio-mark" role="img" aria-label="Fornax" />} />
}
