import { describe, expect, it } from 'vitest'
import { ADDED_KEY, addModel, addedKind, loadAdded, removeAdded } from './addedModels'
import type { AddedModel } from './addedModels'

function memory(initial: Record<string, string> = {}): Storage {
  const m = new Map(Object.entries(initial))
  return {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: k => m.get(k) ?? null,
    key: i => [...m.keys()][i] ?? null,
    removeItem: k => { m.delete(k) },
    setItem: (k, v) => { m.set(k, v) },
  }
}

const added = (ref: string, extra: Partial<AddedModel> = {}): AddedModel => ({
  ref, license: 'apache-2.0', licenseLink: null, cardUrl: `https://huggingface.co/${ref.split(':')[0]}`, files: ['tiny-Q4_K_M.gguf'],
  server: null, added: '2026-12-07T10:00:00.000Z', kind: null, ...extra,
})

describe('added models', () => {
  it('are remembered newest first, one per reference and place, and forgotten', () => {
    const store = memory()
    addModel(added('acme/a-GGUF:Q4_K_M'), store)
    addModel(added('acme/b-GGUF:Q8_0', { license: null }), store)
    addModel(added('acme/a-GGUF:Q4_K_M', { server: 'https://fornax.example' }), store)
    expect(loadAdded(store).map(m => [m.ref, m.server])).toEqual([
      ['acme/a-GGUF:Q4_K_M', 'https://fornax.example'], ['acme/b-GGUF:Q8_0', null], ['acme/a-GGUF:Q4_K_M', null],
    ])
    expect(loadAdded(store)[1]?.license).toBeNull()
    addModel(added('acme/a-GGUF:Q4_K_M', { license: 'mit' }), store)
    expect(loadAdded(store).filter(m => m.ref === 'acme/a-GGUF:Q4_K_M' && m.server == null).map(m => m.license)).toEqual(['mit'])
    expect(removeAdded('acme/a-GGUF:Q4_K_M', null, store).map(m => m.ref)).toEqual(['acme/a-GGUF:Q4_K_M', 'acme/b-GGUF:Q8_0'])
    expect(loadAdded(store)).toHaveLength(2)
  })

  it('keeps the kind the lookup said, and reads an entry from before Studio kept it, or with a kind it can\'t trust, as unknown', () => {
    const store = memory()
    addModel(added('acme/embed-GGUF:Q8_0', { kind: 'embedding' }), store)
    expect(loadAdded(store)[0]?.kind).toBe('embedding')
    const { kind: _, ...older } = added('acme/old-GGUF:Q4_K_M')
    expect(loadAdded(memory({ [ADDED_KEY]: JSON.stringify([older]) }))[0]?.kind).toBeNull()
    for (const kind of [42, 'Embedding!', '<b>']) expect(loadAdded(memory({ [ADDED_KEY]: JSON.stringify([{ ...older, kind }]) }))[0]?.kind).toBeNull()
  })

  it('keeps a lookup\'s kind the same way when it is added as when it is read back', () => {
    expect(addedKind('embedding')).toBe('embedding')
    for (const kind of [null, undefined, 42, 'Embedding!', '<b>', '']) expect(addedKind(kind)).toBeNull()
  })

  it('reads nothing it can\'t trust: no storage, bad JSON, or entries that aren\'t references with a web card', () => {
    expect(loadAdded(null)).toEqual([])
    expect(loadAdded(memory({ [ADDED_KEY]: '{not json' }))).toEqual([])
    expect(loadAdded(memory({ [ADDED_KEY]: '{"ref":"acme/a"}' }))).toEqual([])
    const kept = [
      added('acme/ok-GGUF'),
      { ...added('../etc/passwd') },
      { ...added('acme/js-GGUF'), cardUrl: 'javascript:alert(1)' },
      { ...added('acme/link-GGUF'), licenseLink: 'javascript:alert(1)' },
      { ...added('acme/files-GGUF'), files: [1] },
      null,
    ]
    const read = loadAdded(memory({ [ADDED_KEY]: JSON.stringify(kept) }))
    expect(read.map(m => m.ref)).toEqual(['acme/ok-GGUF', 'acme/link-GGUF'])
    expect(read[1]?.licenseLink).toBeNull()
  })

  it('keeps the list for the window when storage refuses to save it', () => {
    const store = memory()
    store.setItem = () => { throw new Error('quota') }
    expect(addModel(added('acme/a-GGUF'), store).map(m => m.ref)).toEqual(['acme/a-GGUF'])
  })
})
