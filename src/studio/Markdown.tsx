'use client'

import { CodeBlock } from '@liberation-data/desk/react'
import type { ReactElement, ReactNode } from 'react'
import ReactMarkdown from 'react-markdown'
import type { Components, ExtraProps } from 'react-markdown'
import remarkGfm from 'remark-gfm'

/**
 * Where a link in a model's reply may go: the web, or a new mail. Model output is untrusted, so anything else
 * (`javascript:`, `file:`, `data:`, a relative path into Studio's own pages) goes nowhere and stays text.
 */
export function safeUrl(url: string | null | undefined): string | null {
  if (!url) return null
  try {
    const { protocol } = new URL(url)
    return protocol === 'http:' || protocol === 'https:' || protocol === 'mailto:' ? url : null
  } catch {
    return null // relative, or not an address at all
  }
}

/** A fenced block's opening or closing line: up to three spaces, then three or more backticks or tildes. */
const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/

/**
 * A reply still being written, split where markdown stops being safe to draw: from an unclosed fence, or from a table
 * whose last row may not be there yet, the rest is shown as it is typed, so a block doesn't flicker between text and
 * markup as its lines arrive. A finished reply is all markdown.
 */
export function streamingSplit(text: string): { markdown: string; tail: string } {
  const lines = text.split('\n')
  const open = openFenceAt(lines)
  if (open !== null) return at(lines, open)
  // The last block (after the last blank line) is a table still being written if any of its lines is a row.
  const start = lines.reduce((after, l, i) => (l.trim() === '' ? i + 1 : after), 0)
  const row = lines.slice(start).findIndex(l => l.trimStart().startsWith('|'))
  return row >= 0 ? at(lines, start + row) : { markdown: text, tail: '' }
}

/** The line an unclosed fence opens on, or null when every fence is closed. */
function openFenceAt(lines: readonly string[]): number | null {
  return lines.reduce<{ at: number; marker: string } | null>((open, line, i) => {
    const fence = FENCE.exec(line)
    if (!fence) return open
    const marker = fence[1] ?? ''
    if (open === null) return { at: i, marker }
    // a fence closes on the same character, at least as long, with nothing after it
    const closes = marker[0] === open.marker[0] && marker.length >= open.marker.length && (fence[2] ?? '').trim() === ''
    return closes ? null : open
  }, null)?.at ?? null
}

const at = (lines: readonly string[], i: number) => ({ markdown: lines.slice(0, i).join('\n'), tail: lines.slice(i).join('\n') })

/** The languages Desk's CodeBlock highlights, by the names a fence gives them; anything else is plain text. */
const LANGUAGES: Record<string, 'python' | 'typescript' | 'javascript' | 'kotlin' | 'yaml' | 'shell' | 'json'> = {
  python: 'python', py: 'python', typescript: 'typescript', ts: 'typescript', tsx: 'typescript',
  javascript: 'javascript', js: 'javascript', jsx: 'javascript', kotlin: 'kotlin', kt: 'kotlin',
  yaml: 'yaml', yml: 'yaml', shell: 'shell', sh: 'shell', bash: 'shell', zsh: 'shell', console: 'shell', json: 'json',
}

interface HastNode {
  type: string
  value?: string
  tagName?: string
  properties?: { className?: unknown }
  children?: HastNode[]
}

const textOf = (node: HastNode): string => node.value ?? (node.children ?? []).map(textOf).join('')

/** A fenced block as Desk's CodeBlock: copied with its Copy button, highlighted where Desk knows the language. */
function Fenced({ node }: ExtraProps): ReactElement {
  const code = ((node as HastNode | undefined)?.children ?? []).find(c => c.tagName === 'code')
  const classes = code?.properties?.className
  const named = (Array.isArray(classes) ? classes : []).map(String).find(c => c.startsWith('language-'))?.slice('language-'.length)
  const source = code ? textOf(code).replace(/\n$/, '') : ''
  return <CodeBlock code={source} language={(named && LANGUAGES[named.toLowerCase()]) || 'text'} />
}

/** A link opens in the system browser (Electron's window-open handler), never inside Studio; one going elsewhere is text. */
function Link({ href, children }: { href?: string; children?: ReactNode }): ReactElement {
  const url = safeUrl(href)
  return url ? <a href={url} target="_blank" rel="noreferrer">{children}</a> : <span>{children}</span>
}

/** An image is never fetched (a reply could make Studio call any address): its alt text, and the address as a link. */
function Picture({ src, alt }: { src?: string | Blob; alt?: string }): ReactElement {
  const url = typeof src === 'string' ? safeUrl(src) : null
  return (
    <span className="studio-md-image">
      Image{alt ? `: ${alt}` : ''}{url && <> (<a href={url} target="_blank" rel="noreferrer">{url}</a>)</>}
    </span>
  )
}

const COMPONENTS: Components = {
  a: ({ href, children }) => <Link href={href}>{children}</Link>,
  img: ({ src, alt }) => <Picture src={src} alt={alt} />,
  pre: Fenced,
}

interface MdNode { type: string; value?: string; children?: MdNode[] }

/** Raw HTML in a reply is shown as the text it is, never drawn: each HTML node becomes a text node. */
function htmlAsText() {
  const walk = (node: MdNode): void => {
    if (node.type === 'html') node.type = 'text'
    node.children?.forEach(walk)
  }
  return walk
}

const PLUGINS = [remarkGfm, htmlAsText]

/**
 * A model's reply as GitHub-flavoured markdown: built as React elements, never as an HTML string, so nothing in it runs.
 * While `streaming`, an unclosed fence or table is shown as text until it closes (streamingSplit).
 */
export function Markdown({ text, streaming = false }: { text: string; streaming?: boolean }): ReactElement {
  const { markdown, tail } = streaming ? streamingSplit(text) : { markdown: text, tail: '' }
  return (
    <div className="studio-md">
      <ReactMarkdown remarkPlugins={PLUGINS} components={COMPONENTS} urlTransform={url => safeUrl(url) ?? ''}>{markdown}</ReactMarkdown>
      {tail && <p className="studio-md-pending">{tail}</p>}
    </div>
  )
}
