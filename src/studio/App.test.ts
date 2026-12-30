import type { Placement } from './api'
import { Fragment, createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { version } from '../../package.json'
import { AboutContent, DeskProvider, SettingsContent } from '@liberation-data/desk/react'
import { createDesk, declareInstalledApp, isInstalledApp } from '@liberation-data/desk'
import { App, declareInstalled, dockFor, limitsOf, openFromQuery, studioApp } from './App'
import { StudioProvider } from './state'
import { ABOUT_LINKS } from './menus'

afterEach(() => vi.unstubAllGlobals())

it('has every kind of work in the dock, then Memory, and Desk\'s gear and About, and offers the work on an empty desk', () => {
  vi.stubGlobal('window', {})
  const html = renderToStaticMarkup(createElement(App))
  const work = ['Models', 'Chat', 'Image', 'Sound', 'Video', 'Inspect', 'Transcribe']
  const dock = [...html.matchAll(/<button[^>]*class="desk-dock-item"[^>]*>/g)].map(([b]) => /aria-label="([^"]*)"/.exec(b)?.[1])
  expect(dock).toEqual([...work, 'Memory', 'Settings', 'About'])
  // Logs only in the desktop app, which has a log to show (#267).
  expect(dockFor(false).some(entry => entry.type === 'item' && entry.id === 'logs')).toBe(false)
  expect(dockFor(false, true).some(entry => entry.type === 'item' && entry.id === 'logs')).toBe(true)
  for (const name of work) expect(html).toMatch(new RegExp(`<button[^>]*class="desk-button[^>]*>${name}<`))
})

it('declares itself to Desk: name, version and Help\'s links for About, Appearance with its Palette for Settings', () => {
  const app = studioApp(true)
  expect(app.name).toBe('Fornax4j Studio')
  expect(app.version).toBe(version)
  // About links the website and Studio's source, hosted or not, and promotes nothing (#317, #269).
  expect(app.links).toEqual(ABOUT_LINKS)
  expect(studioApp(false, true).links?.map(link => link.label)).toEqual(['Website', 'Source code'])
  expect(renderToStaticMarkup(createElement(Fragment, null, app.legal))).toBe('Made by Jasper Blues, with Claude as AI assistant.<br/>Open source under the Apache License 2.0. © 2026 Liberation Data.')
  expect(app.facts).toBeTypeOf('function')
  expect(app.note).toBeUndefined()
  // In a browser: no facts to read, and a note that says why.
  expect(studioApp(false).facts).toBeUndefined()
  expect(studioApp(false).note).toBeTruthy()
  const appearance = app.settings?.appearance
  expect(typeof appearance === 'object' && appearance.scheme).toBe(true)
  expect(typeof appearance === 'object' && appearance.theme).toBeTruthy()
  // Memory is the model budget, Studio's own, and Server where models run; hosted, models run on the host's server, so neither.
  expect(app.settings?.sections?.map(s => s.id)).toEqual(['memory', 'server'])
  // Hosted, one section, which says the host's theme applies: Desk hides Appearance's rows there (#268).
  expect(studioApp(true, true).settings?.sections?.map(s => s.id)).toEqual(['hosted-appearance'])
})

it('adds Server to Settings in the desktop app, where its choice is, or while the backend runs its own server; never hosted', () => {
  const placement = (inProcess?: boolean): Placement => ({ placement: 'server', server: 'http://127.0.0.1:54154', provided: false, valid: true, problem: null, local: 'on', features: {}, ...(inProcess == null ? {} : { inProcess }) })
  expect(studioApp(true, false, placement(true)).settings?.sections?.map(s => s.id)).toEqual(['memory', 'server'])
  // the desktop app has the choice (fornax-studio#338), with no server in the backend too
  expect(studioApp(true, false, placement()).settings?.sections?.map(s => s.id)).toEqual(['memory', 'server'])
  expect(studioApp(true, false, null).settings?.sections?.map(s => s.id)).toEqual(['memory', 'server'])
  // a browser, only while there is a server in the backend to tell of
  expect(studioApp(false, false, placement(true)).settings?.sections?.map(s => s.id)).toEqual(['memory', 'server'])
  expect(studioApp(false, false, placement()).settings?.sections?.map(s => s.id)).toEqual(['memory'])
  expect(studioApp(true, true, placement(true)).settings?.sections?.map(s => s.id)).toEqual(['hosted-appearance'])
})

const about = () => renderToStaticMarkup(createElement(DeskProvider, { app: studioApp(), children: createElement(StudioProvider, null, createElement(AboutContent)) }))

it('says in a browser that what is running is the desktop app\'s to tell, with nothing to copy', () => {
  vi.stubGlobal('window', {})
  const html = about()
  expect(html).toContain('What is running is told by the desktop app, and this is a browser.')
  expect(html).not.toContain('>Copy<')
  expect(html).not.toContain('Reading what is running')
})

it('says nothing of a browser in the desktop app, and reads what is running instead', () => {
  vi.stubGlobal('window', { studioNative: { about: () => new Promise(() => {}) } })
  const html = about()
  expect(html).not.toContain('this is a browser')
  expect(html).not.toContain('desk-about-note')
  expect(html).toContain('Reading what is running')
})

it('shows Settings\' Appearance: Desk\'s colour scheme, then Studio\'s Palette and, in Fornax\'s, its Background', () => {
  const html = renderToStaticMarkup(createElement(DeskProvider, { app: studioApp(false), children: createElement(SettingsContent) }))
  const legends = [...html.matchAll(/<legend[^>]*>([^<]*)</g)].map(m => m[1])
  expect(legends).toEqual(['Colour scheme', 'Palette', 'Background'])
  for (const value of ['system', 'light', 'dark', 'fornax', 'neutral', 'embers', 'clay']) expect(html).toContain(`value="${value}"`)
})

it('opens at start what ?open= names, Desk\'s panels as its dock opens them, and nothing it does not know', () => {
  const desk = createDesk()
  const openSettings = vi.fn()
  openFromQuery('?open=about,settings,constructor,nope,chat', desk, openSettings)
  expect(openSettings).toHaveBeenCalledOnce()
  expect(desk.getState().windows).toEqual([{ id: 'about', mode: 'filled' }, { id: 'chat', mode: 'filled' }])
  expect(desk.getState().stack.at(-1)).toBe('chat')
  openFromQuery('', desk, openSettings)
  expect(desk.getState().windows).toHaveLength(2)
})

it('gives a window the limits of its kind, a second one too, and none to a name that is no kind', () => {
  expect(limitsOf('chat')).toEqual({ minWidth: 480, minHeight: 400 })
  expect(limitsOf('chat#2')).toEqual(limitsOf('chat'))
  expect(limitsOf('constructor')).toBeNull()
  expect(limitsOf('toString#2')).toBeNull()
  expect(limitsOf('nope')).toBeNull()
})

it('carries the Song window\'s kept place over to Sound as it loads, before its desk opens a window (fornax-studio#310)', async () => {
  const kept = new Map([['desk.layouts.fornax-studio', JSON.stringify({ song: { mode: 'filled' } })]])
  const localStorage = {
    get length() { return kept.size },
    key: (i: number) => [...kept.keys()][i] ?? null,
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    removeItem: (k: string) => void kept.delete(k),
  }
  vi.stubGlobal('window', { localStorage })
  vi.stubGlobal('localStorage', localStorage)
  vi.resetModules()
  await import('./App')
  expect(JSON.parse(kept.get('desk.layouts.fornax-studio')!)).toEqual({ sound: { mode: 'filled' } })
})

it('says it is installed in the desktop app alone: not hosted, nor in a browser tab (HIG §5, desk#342)', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  try {
    expect(declareInstalled(false, false), 'a browser tab').toBe(false)
    expect(declareInstalled(true, true), 'hosted').toBe(false)
    expect(isInstalledApp()).toBe(false)
    expect(declareInstalled(true, false), 'the desktop app').toBe(true)
    expect(isInstalledApp()).toBe(true)
  } finally {
    declareInstalledApp(false)
  }
})
