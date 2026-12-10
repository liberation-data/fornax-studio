import { describe, expect, it, vi } from 'vitest'
import type { ReactElement } from 'react'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Reply, ReplyTools, chatFailure, copyReply } from './Chat'

const qwen = { id: 'chat:qwen3', name: 'Qwen3', takesContext: true, contextLength: 8192, maxContextLength: 40960 }

describe('a chat that fails', () => {
  it('says a prompt longer than the context in words that say what to do, and asks for a larger one', () => {
    expect(chatFailure({ code: 'context_length_exceeded', message: 'prompt (17173 tokens) exceeds context 8192' }, qwen)).toEqual({
      failed: 'Too long for Qwen3’s 8K context. Load it with a larger context in Models.',
      larger: { id: 'chat:qwen3', above: 8192, pinned: false },
    })
  })

  it('asks a pinned model to be pinned again, as its unload unpins it', () => {
    expect(chatFailure({ code: 'context_length_exceeded' }, { ...qwen, pinned: true }).larger).toEqual({ id: 'chat:qwen3', above: 8192, pinned: true })
  })

  it('asks for none where the model has its largest already, or takes no size', () => {
    expect(chatFailure({ code: 'context_length_exceeded' }, { ...qwen, contextLength: 40960 })).toEqual({
      failed: 'Too long for Qwen3’s 40K context. Clear the conversation, or send less.',
    })
    expect(chatFailure({ code: 'context_length_exceeded' }, { ...qwen, takesContext: false })).toEqual({
      failed: 'Too long for Qwen3’s 8K context. Clear the conversation, or send less.',
    })
  })

  it('says any other failure in the server\'s words', () => {
    expect(chatFailure({ message: 'prompt (17173 tokens) exceeds context 8192' }, qwen)).toEqual({ failed: 'prompt (17173 tokens) exceeds context 8192' })
    expect(chatFailure({}, qwen)).toEqual({ failed: 'failed' })
  })
})

describe('a finished reply\'s tools (#69)', () => {
  /** The two buttons ReplyTools draws, with their words, to press. */
  const buttons = (el: ReturnType<typeof ReplyTools>) =>
    (el.props as { children: ReactElement<{ onClick: () => void; children: unknown }>[] }).children
  const tools = (extra: Partial<Parameters<typeof ReplyTools>[0]> = {}) =>
    buttons(ReplyTools({ asText: false, copied: false, onAsText: () => {}, onCopy: () => {}, ...extra }))

  it('switches between the markdown drawn and as it was written', () => {
    const onAsText = vi.fn()
    const [toggle] = tools({ onAsText })
    expect(toggle?.props.children).toBe('Show as text')
    toggle?.props.onClick()
    expect(onAsText).toHaveBeenCalledWith(true)
    expect(tools({ asText: true })[0]?.props.children).toBe('Show formatted')
  })

  it('copies, and says so once it has', () => {
    const onCopy = vi.fn()
    const [, copier] = tools({ onCopy })
    expect(copier?.props.children).toBe('Copy')
    copier?.props.onClick()
    expect(onCopy).toHaveBeenCalled()
    expect(tools({ copied: true })[1]?.props.children).toBe('Copied')
  })

  it('copies the markdown as the model wrote it, and says nothing went where the clipboard refused', async () => {
    const said = vi.fn(), write = vi.fn(async () => {})
    await copyReply('# Title\n**a**', write, said)
    expect([write.mock.calls, said.mock.calls]).toEqual([[['# Title\n**a**']], [[true]]])
    await copyReply('x', async () => { throw new Error('denied') }, said)
    expect(said).toHaveBeenLastCalledWith(false)
  })
})

describe('a reply that is only whitespace (#69)', () => {
  const reply = (text: string, streaming = false) =>
    renderToStaticMarkup(createElement(Reply, { turn: { id: 't', from: 'fornax', text, streaming }, showThinking: false, onLarger: () => {} }))

  it('offers nothing to copy or show as text, and keeps the placeholder while it streams', () => {
    expect(reply('\n\n')).not.toContain('Copy')
    expect(reply('\n', true)).toContain('…')
    expect(reply('Hi')).toContain('Copy')
  })
})
