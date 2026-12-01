import { MenuBar } from '@liberation-data/desk/react'
import type { Menu, MenuHost } from '@liberation-data/desk/react'

/** The desktop app's menu bar, which the preload lends; undefined in a browser, where desk draws one in the page. */
export function menuHost(): MenuHost | undefined {
  const host = typeof window === 'undefined' ? undefined : window.studioNative?.menus
  return typeof host?.publish === 'function' && typeof host.onSelect === 'function' ? host : undefined
}

/** The studio's menus: in the desktop app's menu bar, where nothing is drawn in the page, else in a bar across the page's top. */
export function StudioMenuBar({ menus }: { menus: readonly Menu[] }) {
  const host = menuHost()
  if (host) return <MenuBar menus={menus} host={host} />
  return <MenuBar menus={menus} leading={<span className="studio-mark" role="img" aria-label="Fornax" />} />
}
