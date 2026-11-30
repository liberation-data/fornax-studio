import { MenuBar } from '@liberation-data/desk/react'
import type { Menu, MenuHost } from '@liberation-data/desk/react'
import { bytes } from './format'

/** The desktop app's menu bar, which the preload lends; undefined in a browser, where desk draws one in the page. */
export function menuHost(): MenuHost | undefined {
  const host = typeof window === 'undefined' ? undefined : window.studioNative?.menus
  return typeof host?.publish === 'function' && typeof host.onSelect === 'function' ? host : undefined
}

export interface Pool {
  readonly state: 'down' | 'loaded' | 'idle'
  readonly text: string
}

/** What Fornax holds, in a few words: the models loaded and their memory, or that the backend is down. */
export function pool(problem: string | null, loaded: number, loadedBytes: number | undefined): Pool {
  if (problem) return { state: 'down', text: 'Fornax backend not answering' }
  return loaded ? { state: 'loaded', text: `${loaded} loaded · ${bytes(loadedBytes)}` } : { state: 'idle', text: 'Nothing loaded' }
}

// The light's shape in a native menu bar, which draws text alone, so no colour.
const LIGHT = { down: '×', loaded: '●', idle: '○' } as const

/** The status menu at the end of the bar: a coloured light in the page's own bar, a shape in the desktop app's. */
export function poolMenu({ state, text }: Pool, items: Menu['items'], native: boolean): Menu {
  if (native) return { id: 'pool', label: `${LIGHT[state]} ${text}`, items }
  return {
    id: 'pool',
    label: text,
    title: (
      <span className="studio-pool">
        <span className="studio-pool-dot" data-state={state} aria-hidden="true" />
        {text}
      </span>
    ),
    items,
  }
}

/** The studio's menus: in the desktop app's menu bar, where nothing is drawn in the page, else in a bar across the page's top. */
export function StudioMenuBar({ menus, status }: { menus: readonly Menu[]; status: readonly Menu[] }) {
  const host = menuHost()
  if (host) return <MenuBar menus={menus} status={status} host={host} />
  return <MenuBar menus={menus} status={status} leading={<span className="studio-mark" role="img" aria-label="Fornax" />} />
}
