import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Markdown, safeUrl, streamingSplit } from './Markdown'

const html = (text: string, streaming = false) => renderToStaticMarkup(createElement(Markdown, { text, streaming }))

describe('a reply as markdown (#69)', () => {
  it.each([
    ['a heading', '# Title', /<h1>Title<\/h1>/],
    ['emphasis', '**bold** and *italic* and ~~struck~~', /<strong>bold<\/strong> and <em>italic<\/em> and <del>struck<\/del>/],
    ['a list', '- one\n- two', /<ul>\s*<li>one<\/li>\s*<li>two<\/li>\s*<\/ul>/],
    ['a numbered list', '1. one\n2. two', /<ol>\s*<li>one<\/li>/],
    ['a task list', '- [x] done\n- [ ] not yet', /<input type="checkbox" disabled="" checked=""\/> done/],
    ['a block quote', '> quoted', /<blockquote>\s*<p>quoted<\/p>\s*<\/blockquote>/],
    ['inline code', 'run `npm test`', /<code>npm test<\/code>/],
    ['a table', '| a | b |\n|---|---|\n| 1 | 2 |', /<table>[\s\S]*<th>a<\/th>[\s\S]*<td>2<\/td>/],
  ])('draws %s', (_, text, drawn) => {
    expect(html(text)).toMatch(drawn)
  })

  it('draws a fenced block as Desk\'s code block, with its Copy button, in its language', () => {
    const drawn = html('```ts\nconst a = 1\n```')
    expect(drawn).toMatch(/<button[^>]*>Copy<\/button>/)
    expect(drawn).toContain('const')
    expect(drawn).not.toContain('```')
  })

  it('takes a fence named after an object\'s own property for plain text', () => {
    for (const named of ['constructor', '__proto__', 'toString']) expect(html(`\`\`\`${named}\na\n\`\`\``)).toContain('data-language="text"')
  })

  it('opens a web or mail link outside Studio', () => {
    expect(html('[site](https://example.com) [mail](mailto:a@example.com)'))
      .toMatch(/<a class="desk-link" href="https:\/\/example.com" target="_blank" rel="noreferrer">site<\/a> <a class="desk-link" href="mailto:a@example.com" target="_blank"/)
  })
})

describe('a reply is untrusted (#69)', () => {
  it('shows raw HTML as the text it is, never as markup', () => {
    const drawn = html('Look <img src=x onerror=alert(1)> here\n\n<script>alert(2)</script>')
    expect(drawn).not.toMatch(/<img|<script/)
    expect(drawn).toContain('&lt;img src=x onerror=alert(1)&gt;')
    expect(drawn).toContain('&lt;script&gt;alert(2)&lt;/script&gt;')
  })

  it.each(['javascript:alert(1)', 'file:///etc/passwd', 'data:text/html,hi', '/models', 'models'])('makes a link to %s inert text', href => {
    const drawn = html(`[click](${href})`)
    expect(drawn).not.toContain('<a')
    expect(drawn).toContain('<span>click</span>')
  })

  it('fetches no image: its alt text, and its address as a link', () => {
    const drawn = html('![a cat](https://example.com/cat.png)')
    expect(drawn).not.toContain('<img')
    expect(drawn).toContain('Image: a cat (<a class="desk-link" href="https://example.com/cat.png" target="_blank" rel="noreferrer">https://example.com/cat.png</a>)')
    expect(html('![x](javascript:alert(1))')).not.toMatch(/<img|<a/)
  })

  it('allows only http, https and mailto', () => {
    expect(['https://a.b', 'http://a.b', 'mailto:x@a.b'].map(safeUrl)).toEqual(['https://a.b', 'http://a.b', 'mailto:x@a.b'])
    expect(['javascript:x', 'file:///x', 'x', '', null, undefined].map(safeUrl)).toEqual([null, null, null, null, null, null])
  })

  it('shows a reply nested too deep to draw as text rather than throwing, which would blank the window', () => {
    const deep = `${'>'.repeat(5000)} x`
    expect(html(deep)).toContain(`<p class="studio-md-pending">${'&gt;'.repeat(5000)} x</p>`)
  })
})

describe('a reply still being written (#69)', () => {
  it('shows an unclosed fence as text until it closes', () => {
    expect(streamingSplit('Here:\n```js\nconst a')).toEqual({ markdown: 'Here:', tail: '```js\nconst a' })
    const drawn = html('Here:\n```js\nconst a', true)
    expect(drawn).not.toMatch(/<button/)
    expect(drawn).toContain('<p class="studio-md-pending">```js\nconst a</p>')
    expect(html('Here:\n```js\nconst a\n```', true)).toMatch(/<button[^>]*>Copy<\/button>/)
  })

  it('closes a fence only on the same marker, at least as long, with nothing after it', () => {
    expect(streamingSplit('````\n```\nstill open').tail).toBe('````\n```\nstill open')
    expect(streamingSplit('~~~\n```\n').tail).toBe('~~~\n```\n')
    expect(streamingSplit('```\na\n``` not a close').tail).toBe('```\na\n``` not a close')
    expect(streamingSplit('```\na\n```\nafter')).toEqual({ markdown: '```\na\n```\nafter', tail: '' })
  })

  it('shows a table being written as text until a blank line follows it', () => {
    expect(streamingSplit('Totals:\n| a | b |\n|---|')).toEqual({ markdown: 'Totals:', tail: '| a | b |\n|---|' })
    expect(streamingSplit('| a |\n|---|\n| 1 |\n\nAfter')).toEqual({ markdown: '| a |\n|---|\n| 1 |\n\nAfter', tail: '' })
    expect(html('| a | b |\n|---|---|\n| 1 |', true)).not.toContain('<table')
  })

  it('keeps a table being written as text when its row has just ended', () => {
    expect(streamingSplit('| a |\n|---|\n| 1 |\n')).toEqual({ markdown: '', tail: '| a |\n|---|\n| 1 |\n' })
  })

  it('takes no row inside a closed fence for a table being written', () => {
    expect(streamingSplit('```\n| a |\n```').tail).toBe('')
    expect(streamingSplit('```\na\n\n| b |\n```').tail).toBe('')
  })

  it('finds a fence in a reply written with CRLF, and none in a line of inline code', () => {
    expect(streamingSplit('Here:\r\n```js\r\ncode').tail).toBe('```js\r\ncode')
    expect(streamingSplit('```js\r\ncode\r\n```\r\nafter').tail).toBe('')
    expect(streamingSplit('```npm test``` runs it\nmore').tail).toBe('')
  })

  it('draws all of a finished reply, closed or not', () => {
    expect(html('| a | b |\n|---|---|\n| 1 | 2 |')).toContain('<table')
    expect(html('```\nunclosed')).toMatch(/<button[^>]*>Copy<\/button>/)
  })
})
