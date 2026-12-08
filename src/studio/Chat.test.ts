import { describe, expect, it } from 'vitest'
import { chatFailure } from './Chat'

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
