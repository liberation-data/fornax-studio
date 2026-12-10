import { Alert } from '@liberation-data/desk/react'
import { describe, expect, it, vi } from 'vitest'
import { PinnedConfirm, pinnedAsk } from './PinnedConfirm'

describe('the question asked before a pinned model is let go of (#97)', () => {
  it('asks before an unload in the words decided, naming the model', () => {
    expect(pinnedAsk('unload', 'Qwen3 4B Instruct')).toEqual({
      title: 'Unload Qwen3 4B Instruct?',
      message: 'This model is pinned. Pinning keeps it loaded with its memory set aside, so requests to it start straight away and'
        + ' nothing else can take memory that other work depends on. If you unload it, the next request has to load it again, and'
        + ' that memory may be gone by then.',
      confirmLabel: 'Unload anyway',
      cancelLabel: 'Keep loaded',
    })
  })

  it('asks before an unpin in the words decided, naming the model', () => {
    expect(pinnedAsk('unpin', 'Qwen3 4B Instruct')).toEqual({
      title: 'Unpin Qwen3 4B Instruct?',
      message: 'Pinning keeps this model loaded with its memory set aside, so requests to it start straight away and nothing else'
        + ' can take memory that other work depends on. Once unpinned, Studio may unload it when another model needs the room.',
      confirmLabel: 'Unpin',
      cancelLabel: 'Keep pinned',
    })
  })

  it('keeps the model by default: a destructive Alert, whose Keep cancels and whose other button goes ahead', () => {
    const onKeep = vi.fn(), onGo = vi.fn()
    const alert = PinnedConfirm({ what: 'unload', name: 'Qwen3 4B Instruct', onKeep, onGo })
    expect(alert.type).toBe(Alert)
    const p = alert.props as { open: boolean; destructive: boolean; cancelLabel: string; onCancel: () => void; onConfirm: () => void }
    expect([p.open, p.destructive, p.cancelLabel]).toEqual([true, true, 'Keep loaded'])
    p.onCancel()
    expect([onKeep.mock.calls.length, onGo.mock.calls.length]).toEqual([1, 0])
    p.onConfirm()
    expect(onGo).toHaveBeenCalledTimes(1)
  })
})
