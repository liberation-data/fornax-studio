import { createElement } from 'react'
import type { ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { App } from './App'
import { defaultWelcome, WelcomeAction, WelcomeText } from './Welcome'
import type { GivenWelcome } from './Welcome'

// The host's welcome as Desk's hook would give it, for the App's empty desk: no DOM here, so no host connects.
const { host } = vi.hoisted(() => ({ host: { welcome: null as GivenWelcome } }))
vi.mock('@liberation-data/desk/react', async original => ({ ...await original<object>(), useHostWelcome: () => host.welcome }))
afterEach(() => { host.welcome = null; vi.unstubAllGlobals() })

const text = (props: Parameters<typeof WelcomeText>[0]) => renderToStaticMarkup(createElement(WelcomeText, props))

it('shows Studio\'s own words, hosted or not, when the host says no welcome (fornax-studio#194)', () => {
  expect(text({ hosted: true, given: null })).toBe(`<h2>Fornax4j Studio</h2><p>${defaultWelcome(true).replace(/’/g, '’')}</p>`)
  expect(text({ hosted: false, given: null })).toContain(defaultWelcome(false))
})

it('shows the host\'s welcome in place of Studio\'s, as plain text with its line breaks kept', () => {
  const html = text({ hosted: true, given: { welcome: { title: 'Models in this workspace', body: 'Open a model from the dock.\nIts results land in your files.' }, run: () => {} } })
  expect(html).toContain('<h2>Models in this workspace</h2>')
  expect(html).toContain('<p class="studio-host-welcome">Open a model from the dock.\nIts results land in your files.</p>')
  expect(html).not.toContain(defaultWelcome(true))
  // Text, never markup.
  expect(text({ hosted: true, given: { welcome: { body: '<b>bold</b>' }, run: () => {} } })).toContain('&lt;b&gt;bold&lt;/b&gt;')
})

it('keeps Studio\'s name as the heading when the host gives no title', () => {
  expect(text({ hosted: true, given: { welcome: { body: 'Hello.' }, run: () => {} } })).toMatch(/^<h2>Fornax4j Studio<\/h2>/)
})

it('opens a link action as any link, and sends a command action back to the host', () => {
  const link = text({ hosted: true, given: { welcome: { body: 'Hi.', action: { label: 'Read the guide', href: 'https://example.com/guide' } }, run: () => {} } })
  expect(link).toContain('<a href="https://example.com/guide" target="_blank" rel="noreferrer">Read the guide</a>')
  const run = vi.fn()
  const button = WelcomeAction({ action: { label: 'Open the model library', command: 'library' }, run }) as ReactElement<{ onClick: () => void; children: string }>
  expect(button.props.children).toBe('Open the model library')
  button.props.onClick()
  expect(run).toHaveBeenCalledOnce()
  expect(text({ hosted: true, given: { welcome: { body: 'Hi.' }, run } })).not.toMatch(/<a |<button/)
})

it('shows the host\'s welcome on the App\'s empty desk, its work buttons still under it, and Studio\'s own words again once the host says none', () => {
  vi.stubGlobal('window', {})
  host.welcome = { welcome: { title: 'Models in this workspace', body: 'Open a model from the dock.', action: { label: 'Open the library', command: 'library' } }, run: () => {} }
  const html = renderToStaticMarkup(createElement(App))
  expect(html).toContain('<h2>Models in this workspace</h2>')
  expect(html).toContain('Open a model from the dock.')
  expect(html).not.toContain(defaultWelcome(false))
  expect(html).toMatch(/<button[^>]*class="desk-button[^>]*>Open the library</)
  for (const name of ['Models', 'Chat', 'Image', 'Sound', 'Video', 'Inspect', 'Transcribe']) expect(html).toMatch(new RegExp(`<button[^>]*class="desk-button[^>]*>${name}<`))
  host.welcome = null
  expect(renderToStaticMarkup(createElement(App))).toContain(defaultWelcome(false))
})
