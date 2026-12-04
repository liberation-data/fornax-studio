import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { App } from './App'

afterEach(() => vi.unstubAllGlobals())

it('has every kind of work in the dock, then Memory, Settings and About, and offers the work on an empty desk', () => {
  vi.stubGlobal('window', {})
  const html = renderToStaticMarkup(createElement(App))
  const work = ['Models', 'Chat', 'Image', 'Song', 'Video', 'Inspect', 'Transcribe']
  const dock = [...html.matchAll(/<button[^>]*class="desk-dock-item"[^>]*>/g)].map(([b]) => /aria-label="([^"]*)"/.exec(b)?.[1])
  expect(dock).toEqual([...work, 'Memory', 'Settings', 'About'])
  for (const name of work) expect(html).toMatch(new RegExp(`<button[^>]*class="desk-button[^>]*>${name}<`))
})
