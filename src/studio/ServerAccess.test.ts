import { createElement, isValidElement } from 'react'
import type { ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AddedByYou, unpinned } from './AddedByYou'
import type { AddedModel } from './addedModels'
import { pinned } from './AddModel'
import type { ModelLookup } from './api'
import { adminCommand, CommandToCopy, copyCommand, saidAgain, SERVER_ACCESS, serverAccessWords, ServerCantDownload } from './ServerAccess'

const COMMIT = '0123456789abcdef0123456789abcdef01234567'
const lookup = (id: string): Pick<ModelLookup, 'id' | 'repo' | 'commit'> => ({ id, repo: 'acme/Locked-GGUF', commit: COMMIT })

afterEach(() => vi.unstubAllGlobals())

describe('the admin\'s command', () => {
  it('is fornax pull of the pinned reference: the revision shown, and the quant where there is one', () => {
    expect(adminCommand(pinned(lookup('acme/Locked-GGUF:Q4_K_M')))).toBe(`fornax pull acme/Locked-GGUF@${COMMIT}:Q4_K_M`)
    expect(adminCommand(pinned(lookup('acme/Locked-GGUF@v2:sub/locked-Q8_0.gguf')))).toBe(`fornax pull acme/Locked-GGUF@${COMMIT}:sub/locked-Q8_0.gguf`)
    expect(adminCommand(pinned(lookup('acme/Locked-GGUF')))).toBe(`fornax pull acme/Locked-GGUF@${COMMIT}`)
  })
})

describe('the words', () => {
  it('say what to do, and what is missing, without a word about tokens', () => {
    const w = serverAccessWords('acme/Locked-GGUF')
    expect(w.main).toBe('This server can\'t download acme/Locked-GGUF: it needs access the server doesn\'t have. Ask your admin to install the model on this server.')
    expect(w.details).toContain('Hugging Face access')
    expect(`${w.main} ${w.details}`.toLowerCase()).not.toContain('token')
  })
})

describe('copying the command', () => {
  /** The Copy button the component draws, and its click. */
  const copy = (command: string, onCopied: (words: string) => void) => {
    const tree = CommandToCopy({ command, model: 'acme/Locked-GGUF', onCopied }) as ReactElement<{ children: unknown[] }>
    const button = tree.props.children.find(c => isValidElement(c) && (c.props as { 'aria-label'?: string })['aria-label'] != null) as ReactElement<{ 'aria-label': string; onClick: () => void }>
    expect(button.props['aria-label']).toBe('Copy command for acme/Locked-GGUF')
    button.props.onClick()
  }

  it('writes the command to the clipboard and says so', async () => {
    const writeText = vi.fn(() => Promise.resolve())
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    const said = vi.fn()
    copy(`fornax pull acme/Locked-GGUF@${COMMIT}:Q4_K_M`, said)
    await vi.waitFor(() => expect(said).toHaveBeenCalledWith('Command copied'))
    expect(writeText).toHaveBeenCalledWith(`fornax pull acme/Locked-GGUF@${COMMIT}:Q4_K_M`)
  })

  it('says so when the clipboard can\'t be reached', async () => {
    vi.stubGlobal('navigator', { clipboard: { writeText: () => Promise.reject(new Error('denied')) } })
    const said = vi.fn()
    await copyCommand('fornax pull x/y', said)
    expect(said).toHaveBeenCalledWith('Could not reach the clipboard')
  })

  it('changes the live region\'s text on a second copy with the same words, so it is said again', () => {
    const first = saidAgain('', 'Command copied')
    const second = saidAgain(first, 'Command copied')
    const third = saidAgain(second, 'Command copied')
    expect(first).toBe('Command copied')
    expect(second).not.toBe(first)
    expect(second.trim()).toBe('Command copied')
    expect(third).not.toBe(second)
    expect(saidAgain(first, 'Could not reach the clipboard')).toBe('Could not reach the clipboard')
  })
})

describe('an added model the server can\'t download', () => {
  it('is named by its reference without the commit, so two quants of one repo are told apart', () => {
    expect(unpinned(`acme/Locked-GGUF@${COMMIT}:Q4_K_M`)).toBe('acme/Locked-GGUF:Q4_K_M')
    expect(unpinned(`acme/Locked-GGUF@${COMMIT}:sub/locked-Q8_0.gguf`)).toBe('acme/Locked-GGUF:sub/locked-Q8_0.gguf')
    expect(unpinned(`acme/Locked-GGUF@${COMMIT}`)).toBe('acme/Locked-GGUF')
  })

  it('shows the message, the command to copy and a live region, not the server\'s words', () => {
    const m: AddedModel = {
      ref: `acme/Locked-GGUF@${COMMIT}:Q4_K_M`, license: 'other', licenseLink: null, cardUrl: 'https://huggingface.co/acme/Locked-GGUF',
      files: ['locked-Q4_K_M.gguf'], server: 'https://fornax.example:8443', added: '2026-12-07T10:00:00.000Z', kind: null,
    }
    const html = renderToStaticMarkup(createElement(AddedByYou, {
      models: [m], progress: {}, downloaded: () => false, onGet: () => {}, onCancel: () => {}, onRemove: () => {},
      failures: { [m.ref]: { id: m.ref, reason: SERVER_ACCESS, message: 'The server (https://fornax.example:8443): access denied, set HF_TOKEN' } },
    }))
    expect(html).toContain('This server can&#x27;t download acme/Locked-GGUF:Q4_K_M: it needs access the server doesn&#x27;t have. Ask your admin to install the model on this server.')
    expect(html).toContain(`<code>fornax pull acme/Locked-GGUF@${COMMIT}:Q4_K_M</code>`)
    expect(html).toContain('aria-label="Copy command for acme/Locked-GGUF:Q4_K_M"')
    expect(html).toContain('<span class="desk-text-muted" role="status">')   // what copying did is shown as well as said: a failed copy isn't silent to the eye
    expect(html).not.toContain('HF_TOKEN')
  })

  it('gives a catalogue row the alias the server was asked to pull, unpinned, and an empty live region before a copy', () => {
    const html = renderToStaticMarkup(createElement(ServerCantDownload, { model: 'Qwen3 4B', reference: 'qwen3-4b' }))
    expect(html).toContain('This server can&#x27;t download Qwen3 4B:')
    expect(html).toContain('<code>fornax pull qwen3-4b</code>')
    expect(html).toContain('aria-label="Copy command for Qwen3 4B"')
    expect(html).toContain('role="status"></span>')
  })
})
