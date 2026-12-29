import { describe, expect, it } from 'vitest'
import type { Model } from './api'
import { chosenGroup, groupKey, groupKinds, groupModels, groupName, groupPinned, groupSize, groupState, groupsShown } from './modelGroups'

const model = (id: string, extra: Partial<Model> = {}) => ({
  id, name: id.slice(id.indexOf(':') + 1), kind: id.slice(0, id.indexOf(':')) || 'chat', engine: 'llama.cpp', available: true, sizeBytes: 1024,
  parts: [], loaded: false, inUse: false, loading: false, stub: false, license: null, loadSeconds: null, ...extra,
}) as Model

describe('a model\'s group', () => {
  it('is what follows its kind, case aside, as a server\'s ids are matched', () => {
    expect(groupKey('chat:qwen3-vl-4b')).toBe('qwen3-vl-4b')
    expect(groupKey('vision:Qwen3-VL-4B')).toBe('qwen3-vl-4b')
    expect(groupKey('chat:acme/x-GGUF:Q4_K_M')).toBe('acme/x-gguf:q4_k_m')
    expect(groupKey('plain')).toBe('plain')
    // a kept fine-tune is a group of its own, not its base set's (fornax4j#980)
    expect(groupKey('video:ltx-2.5-distilled+acme/Ink-Tune:q8_0')).toBe('ltx-2.5-distilled+acme/ink-tune:q8_0')
  })

  it('holds each kind of a set once, in the list\'s order, where its first kind is listed (fornax-studio#187)', () => {
    const groups = groupModels([model('chat:qwen3-vl-4b'), model('chat:qwen3-0.6b'), model('vision:qwen3-vl-4b', { sizeBytes: 2048 })])
    expect(groups.map(g => [g.key, g.models.map(m => m.id)])).toEqual([
      ['qwen3-vl-4b', ['chat:qwen3-vl-4b', 'vision:qwen3-vl-4b']],
      ['qwen3-0.6b', ['chat:qwen3-0.6b']],
    ])
    const [vl] = groups
    expect(groupKinds(vl!)).toBe('Chat, Vision')
    expect(groupName(vl!)).toBe('qwen3-vl-4b')
    // a vision set's files are its chat model's and its projector, so the largest is the set's
    expect(groupSize(vl!)).toBe(2048)
    expect(groupSize(groupModels([model('chat:a', { sizeBytes: -1 })])[0]!)).toBe(-1)
  })

  it('is pinned when any of its kinds is', () => {
    expect(groupPinned(groupModels([model('chat:a'), model('vision:a', { pinned: true })])[0]!)).toBe(true)
    expect(groupPinned(groupModels([model('chat:a'), model('vision:a', { pinned: false })])[0]!)).toBe(false)
  })

  it('is lit by its most pressing kind: failed or missing, then busy, then loaded, else off', () => {
    const lit = (...ms: Model[]) => groupState(groupModels(ms)[0]!, () => false, 'http://s').color
    expect(lit(model('chat:a'), model('vision:a'))).toBe('off')
    expect(lit(model('chat:a', { loaded: true }), model('vision:a'))).toBe('green')
    expect(lit(model('chat:a', { loaded: true }), model('vision:a', { loading: true }))).toBe('amber')
    expect(lit(model('chat:a', { loading: true }), model('vision:a', { available: false }))).toBe('red')
    // a load asked for and not yet answered is busy
    expect(groupState(groupModels([model('chat:a')])[0]!, id => id === 'chat:a', null).color).toBe('amber')
  })

  it('is lit red, its words saying so, when a kind\'s last Load, Unload or Pin failed', () => {
    const failed = groupState(groupModels([model('chat:a', { loaded: true }), model('vision:a')])[0]!, () => false, 'http://s', id => id === 'vision:a')
    expect(failed).toEqual({ color: 'red', words: 'Chat: Loaded · Vision: Not loaded · Failed' })
  })

  it('says one kind\'s words alone, and each kind\'s where it has several, for the light\'s tooltip', () => {
    expect(groupState(groupModels([model('chat:a', { loaded: true })])[0]!, () => false, 'http://s').words).toBe('Loaded')
    expect(groupState(groupModels([model('chat:a', { loaded: true }), model('vision:a')])[0]!, () => false, 'http://s').words)
      .toBe('Chat: Loaded · Vision: Not loaded')
  })

  it('shown in the detail is the one chosen while the list has it', () => {
    const groups = groupModels([model('chat:a'), model('chat:b')])
    expect(chosenGroup(groups, 'b')?.key).toBe('b')
    expect(chosenGroup(groups, 'gone')).toBeNull()
    expect(chosenGroup(groups, null)).toBeNull()
  })

  it('is listed whole when any of its kinds is shown, and not when none is', () => {
    const all = [model('chat:a'), model('vision:a'), model('chat:b')]
    const shown = groupsShown(all, [all[1]!])
    expect(shown.map(g => g.key)).toEqual(['a'])
    expect(shown[0]?.models.map(m => m.id)).toEqual(['chat:a', 'vision:a'])
    expect(groupsShown(all, [])).toEqual([])
  })
})

describe('a group held back where models run now (fornax-studio#359)', () => {
  it('is listed as not available now, unlit, while its kind is held back', () => {
    const g = groupModels([model('video:ltx')])[0]!
    expect(groupState(g, () => false, 'http://127.0.0.1:54154', () => false, { video: 'Video runs on Studio’s own server for now.' }))
      .toEqual({ color: 'off', words: 'Not available now' })
    expect(groupState(g, () => false, null).words).toBe('In the cache')
  })

  it('still says missing files first', () => {
    const g = groupModels([model('video:ltx', { available: false })])[0]!
    expect(groupState(g, () => false, null, () => false, { video: 'held' }).words).toBe('Missing files')
  })
})
