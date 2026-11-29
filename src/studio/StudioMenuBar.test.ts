import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDesk } from '@liberation-data/desk'
import { DeskProvider, menuAction } from '@liberation-data/desk/react'
import { StudioMenuBar, menuHost, pool, poolMenu } from './StudioMenuBar'

const menus = [{ id: 'studio', label: 'Fornax Studio', emphasis: true, items: [menuAction('Models…', () => {})] }]
const draw = (native: boolean) =>
  renderToStaticMarkup(createElement(DeskProvider, {
    desk: createDesk(),
    children: createElement(StudioMenuBar, { menus, status: [poolMenu(pool(null, 0, 0), [], native)] }),
  }))

afterEach(() => vi.unstubAllGlobals())

describe('StudioMenuBar', () => {
  it('draws no bar in the desktop app, whose own menu bar has the menus', () => {
    vi.stubGlobal('window', { studioNative: { platform: 'linux', menus: { publish: () => {}, onSelect: () => () => {} } } })
    expect(menuHost()).toBeDefined()
    expect(draw(true)).toBe('')
  })

  it('draws one in a browser', () => {
    vi.stubGlobal('window', {})
    expect(menuHost()).toBeUndefined()
    const html = draw(false)
    expect(html).toContain('Fornax Studio')
    expect(html).toContain('Nothing loaded')
    expect(html).toContain('studio-mark')
  })

  it('draws one in a desktop app whose preload lends no menu bar', () => {
    vi.stubGlobal('window', { studioNative: { platform: 'linux' } })
    expect(draw(false)).toContain('Fornax Studio')
  })
})

describe('the model status', () => {
  it('says what is loaded, or that the backend is down', () => {
    expect(pool(null, 0, 0)).toEqual({ state: 'idle', text: 'Nothing loaded' })
    expect(pool(null, 2, 3e9)).toMatchObject({ state: 'loaded', text: expect.stringMatching(/^2 loaded · /) as string })
    expect(pool('HTTP 502', 2, 3e9)).toEqual({ state: 'down', text: 'Fornax backend not answering' })
  })

  it('is a shape in a native bar, and a coloured light in the page\'s', () => {
    expect(poolMenu(pool(null, 0, 0), [], true).label).toBe('○ Nothing loaded')
    expect(poolMenu(pool(null, 1, 1), [], true).label).toMatch(/^● 1 loaded/)
    expect(poolMenu(pool('x', 1, 1), [], true).label).toBe('× Fornax backend not answering')
    const drawn = poolMenu(pool(null, 0, 0), [], false)
    expect(drawn.label).toBe('Nothing loaded')
    expect(renderToStaticMarkup(createElement('i', null, drawn.title))).toContain('data-state="idle"')
  })
})
