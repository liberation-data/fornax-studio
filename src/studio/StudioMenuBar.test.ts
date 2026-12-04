import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDesk } from '@liberation-data/desk'
import { DeskProvider, menuAction } from '@liberation-data/desk/react'
import { StudioMenuBar, menuHost } from './StudioMenuBar'

const menus = [{ id: 'studio', label: 'Fornax4j Studio', emphasis: true, items: [menuAction('Models…', () => {})] }]
const draw = () =>
  renderToStaticMarkup(createElement(DeskProvider, {
    desk: createDesk(),
    children: createElement(StudioMenuBar, { menus }),
  }))

afterEach(() => vi.unstubAllGlobals())

describe('StudioMenuBar', () => {
  it('draws no bar in the desktop app, whose own menu bar has the menus', () => {
    vi.stubGlobal('window', { studioNative: { platform: 'linux', menus: { publish: () => {}, onSelect: () => () => {} } } })
    expect(menuHost()).toBeDefined()
    expect(draw()).toBe('')
  })

  it('draws one in a browser', () => {
    vi.stubGlobal('window', {})
    expect(menuHost()).toBeUndefined()
    const html = draw()
    expect(html).toContain('Fornax4j Studio')
    expect(html).not.toContain('Nothing loaded')
    expect(html).toContain('studio-mark')
  })

  it('draws Help in a browser as the right-most menu, after any the studio adds', () => {
    vi.stubGlobal('window', {})
    const html = renderToStaticMarkup(createElement(DeskProvider, {
      desk: createDesk(),
      children: createElement(StudioMenuBar, { menus: [...menus, { id: 'tools', label: 'Tools', items: [menuAction('Probe', () => {})] }] }),
    }))
    const titles = [...html.matchAll(/<button[^>]*aria-haspopup="menu"[^>]*>(.*?)<\/button>/g)].map(m => (m[1] ?? '').replace(/<[^>]+>/g, ''))
    expect(titles.at(-1)).toBe('Help')
    expect(titles).toEqual(['Fornax4j Studio', 'Tools', 'Help'])
  })

  it('draws one in a desktop app whose preload lends no menu bar', () => {
    vi.stubGlobal('window', { studioNative: { platform: 'linux' } })
    expect(draw()).toContain('Fornax4j Studio')
  })
})
