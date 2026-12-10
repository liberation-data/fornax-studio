import { Alert } from '@liberation-data/desk/react'
import { describe, expect, it, vi } from 'vitest'
import type { Model } from './api'
import { PinnedConfirm, pinnedAsk, stillAsking } from './PinnedConfirm'

const model = (extra: Partial<Model> = {}) => ({ id: 'chat:qwen3-4b', name: 'Qwen3 4B', loaded: true, pinned: true, ...extra }) as Model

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

  it('drops the question once it no longer holds: the model gone, unpinned, or (for an unload) unloaded meanwhile', () => {
    const unload = { id: 'chat:qwen3-4b', what: 'unload' } as const, unpin = { id: 'chat:qwen3-4b', what: 'unpin' } as const
    expect(stillAsking(unload, [model()])?.name).toBe('Qwen3 4B')
    expect(stillAsking(unpin, [model({ loaded: false })])?.name).toBe('Qwen3 4B')
    expect(stillAsking(unload, [model({ loaded: false })])).toBeNull()
    expect(stillAsking(unload, [model({ pinned: false })])).toBeNull()
    expect(stillAsking(unpin, [model({ pinned: false })])).toBeNull()
    expect(stillAsking(unpin, [model({ id: 'chat:other' })])).toBeNull()
    expect(stillAsking(null, [model()])).toBeNull()
  })
})
