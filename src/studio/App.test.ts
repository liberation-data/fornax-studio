import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { version } from '../../package.json'
import { AboutContent, DeskProvider } from '@liberation-data/desk/react'
import { App, STUDIO_APP } from './App'
import { StudioProvider } from './state'
import { HELP_LINKS } from './menus'

afterEach(() => vi.unstubAllGlobals())

it('has every kind of work in the dock, then Memory, and Desk\'s gear and About, and offers the work on an empty desk', () => {
  vi.stubGlobal('window', {})
  const html = renderToStaticMarkup(createElement(App))
  const work = ['Models', 'Chat', 'Image', 'Song', 'Video', 'Inspect', 'Transcribe']
  const dock = [...html.matchAll(/<button[^>]*class="desk-dock-item"[^>]*>/g)].map(([b]) => /aria-label="([^"]*)"/.exec(b)?.[1])
  expect(dock).toEqual([...work, 'Memory', 'Settings', 'About'])
  for (const name of work) expect(html).toMatch(new RegExp(`<button[^>]*class="desk-button[^>]*>${name}<`))
})

it('declares itself to Desk: name, version and Help\'s links for About, Appearance with its Palette for Settings', () => {
  const app = STUDIO_APP
  expect(app.name).toBe('Fornax4j Studio')
  expect(app.version).toBe(version)
  expect(app.links).toEqual(HELP_LINKS)
  expect(app.facts).toBeTypeOf('function')
  const appearance = app.settings?.appearance
  expect(typeof appearance === 'object' && appearance.scheme).toBe(true)
  expect(typeof appearance === 'object' && appearance.theme).toBeTruthy()
})

const about = () => renderToStaticMarkup(createElement(DeskProvider, { app: STUDIO_APP, children: createElement(StudioProvider, null, createElement(AboutContent)) }))

it('says in a browser that what is running is the desktop app\'s to tell, with nothing to copy', () => {
  vi.stubGlobal('window', {})
  const html = about()
  expect(html).toContain('What is running is told by the desktop app, and this is a browser.')
  expect(html).not.toContain('>Copy<')
  expect(html).not.toContain('Reading what is running')
})

