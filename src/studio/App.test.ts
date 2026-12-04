import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { version } from '../../package.json'
import { App, studioApp } from './App'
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

it('declares itself to Desk: name, version and Help\'s links for About, Appearance with its Colours for Settings', () => {
  const app = studioApp(true)
  expect(app.name).toBe('Fornax4j Studio')
  expect(app.version).toBe(version)
  expect(app.links).toEqual(HELP_LINKS)
  const appearance = app.settings?.appearance
  expect(typeof appearance === 'object' && appearance.scheme).toBe(true)
  expect(typeof appearance === 'object' && appearance.theme).toBeTruthy()
})

it('says what is running only in the desktop app: a browser has no facts, and so no Copy', () => {
  expect(studioApp(true).facts).toBeTypeOf('function')
  expect(studioApp(false).facts).toBeUndefined()
})
