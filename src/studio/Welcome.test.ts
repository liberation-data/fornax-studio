import { createElement } from 'react'
import type { ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { defaultWelcome, WelcomeAction, WelcomeText } from './Welcome'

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
