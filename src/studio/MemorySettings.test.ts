import { Button, TextField } from '@liberation-data/desk/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { MemorySettings } from './api'
import { budgetText, budgetWords, MemorySettings as MemorySection, typedBudget } from './MemorySettings'

const { hooks, api } = vi.hoisted(() => ({
  // React's hooks as the section's own, when it is driven: there is no DOM here for React to do it.
  hooks: { current: null as null | Record<'useState' | 'useEffect', (...args: never[]) => unknown> },
  api: { memorySettings: (() => Promise.reject(new Error('unset'))) as () => Promise<unknown>, saveBudget: (() => Promise.reject(new Error('unset'))) as (gb: number | null) => Promise<unknown> },
}))
vi.mock('react', async original => {
  const react = await original<Record<string, (...args: never[]) => unknown>>()
  const own = (name: 'useState' | 'useEffect') => (...args: never[]) => (hooks.current ?? react)[name]!(...args)
  return { ...react, useState: own('useState'), useEffect: own('useEffect') }
})
vi.mock('./api', () => ({ memorySettings: () => api.memorySettings(), saveBudget: (gb: number | null) => api.saveBudget(gb) }))

const GB = 2 ** 30
const REASON = 'the GPU’s share of it (VRAM and GTT), 64.7 GB, within this machine’s 121.5 GB less the 16 GB floor'
const memory = (m: Partial<MemorySettings> = {}): MemorySettings => ({
  budgetBytes: 64 * GB, source: 'machine', savedGb: null, automatic: { bytes: 64 * GB, source: 'machine', reason: REASON }, ...m,
})

describe('the model budget in Settings', () => {
  it('says the budget in force, who chose it, and how Automatic is arrived at', () => {
    expect(budgetWords(memory())).toEqual([
      'Models loaded here may hold up to 64.0 GB of memory now (Automatic).',
      `Automatic is 64.0 GB: ${REASON}.`,
    ])
    expect(budgetWords(memory({ budgetBytes: 48 * GB, source: 'settings', savedGb: 48 }))[0])
      .toBe('Models loaded here may hold up to 48.0 GB of memory now (set here).')
  })

  it('says what the next start takes where it differs, since the budget applies at the start', () => {
    expect(budgetWords(memory({ savedGb: 96 }))[2]).toBe('From the next start: 96.0 GB.')
    expect(budgetWords(memory({ budgetBytes: 48 * GB, source: 'settings', savedGb: null }))[2], 'back to Automatic')
      .toBe('From the next start: 64.0 GB (Automatic).')
    expect(budgetWords(memory({ budgetBytes: 48 * GB, source: 'settings', savedGb: 48 }))).toHaveLength(2)
    // The backend's bytes are the GB truncated, so a saved budget whose bytes aren't whole is the one in force, not another.
    expect(budgetWords(memory({ budgetBytes: Math.trunc(16.7 * GB), source: 'settings', savedGb: 16.7 }))).toHaveLength(2)
  })

  it('says the property or environment wins over the one saved here', () => {
    expect(budgetWords(memory({ budgetBytes: 12 * GB, source: 'environment', savedGb: 48 })))
      .toEqual(['Models loaded here may hold up to 12.0 GB of memory now.',
        'FORNAX_STUDIO_BUDGET_GB sets it when Studio starts, and wins over the budget saved here.'])
    expect(budgetWords(memory({ source: 'property' }))[1]).toContain('fornax.studio.budget')
  })

  it('takes a number of GB above 0, or empty for Automatic, and nothing else', () => {
    expect(typedBudget(' 48 ')).toBe(48)
    expect(typedBudget('16.5')).toBe(16.5)
    expect(typedBudget('')).toBeNull()
    expect(typedBudget('  ')).toBeNull()
    for (const bad of ['0', '-4', 'lots', 'Infinity', '1e999', '1e-12']) expect(typedBudget(bad), bad).toBeUndefined()
    expect(budgetText(null)).toBe('')
    expect(budgetText(48)).toBe('48')
  })
})

describe('the Memory section, as it is used', () => {
  type Node = { type: unknown; props: Record<string, unknown> & { children?: unknown } }
  let cells: unknown[]
  let tree: unknown
  let saved: (number | null)[]
  const render = () => {
    const effects: (() => void)[] = []
    let at = 0
    hooks.current = {
      useState: (first: unknown) => {
        const i = at++
        if (!(i in cells)) cells[i] = first
        return [cells[i], (next: unknown) => { cells[i] = next }]
      },
      useEffect: (f: () => void) => {
        const i = at++
        if (!(i in cells)) { cells[i] = true; effects.push(f) }
      },
    } as never
    tree = MemorySection()
    hooks.current = null
    effects.forEach(f => f())
  }
  const settle = async () => { for (let i = 0; i < 5; i++) await new Promise(r => setTimeout(r, 0)); render() }
  const all = (node: unknown): Node[] => Array.isArray(node) ? node.flatMap(all)
    : node && typeof node === 'object' && 'props' in node
      ? [node as Node, ...Object.values((node as Node).props).flatMap(p => p && typeof p === 'object' ? all(p) : [])] : []
  const text = () => all(tree).flatMap(n => typeof n.props.children === 'string' ? [n.props.children]
    : Array.isArray(n.props.children) ? [n.props.children.filter(c => typeof c === 'string').join('')] : [])
  const field = () => all(tree).find(n => n.type === TextField)?.props as { value: string; disabled: boolean; error?: string; onChange: (e: { target: { value: string } }) => void }
  const save = () => all(tree).find(n => n.type === Button)!.props as { disabled: boolean; intent?: string; onClick: () => void }
  const type = async (value: string) => { field().onChange({ target: { value } }); render() }

  beforeEach(() => {
    cells = []
    saved = []
    api.memorySettings = () => Promise.resolve(memory())
    api.saveBudget = gb => { saved.push(gb); return Promise.resolve(memory({ savedGb: gb })) }
  })

  it('says it is reading, then the budget, with the field empty for Automatic and nothing to save', async () => {
    render()
    expect(text()).toContain('Reading…')
    await settle()
    expect(text()).toContain(budgetWords(memory())[0])
    expect(field().value).toBe('')
    expect(field().disabled).toBe(false)
    expect(save().disabled, 'Automatic already').toBe(true)
    expect(save().intent, 'the section\'s one primary (#262)').toBe('default')
  })

  it('says why where the backend can\'t say its budget, as an older one can\'t', async () => {
    api.memorySettings = () => Promise.reject(new Error('404 Not Found'))
    render()
    await settle()
    expect(text()).toContain('Studio\'s backend can\'t say its model budget: 404 Not Found')
    expect(field()).toBeUndefined()
  })

  it('saves a budget typed, refuses one that isn\'t a number above 0, and goes back to Automatic when emptied', async () => {
    api.memorySettings = () => Promise.resolve(memory({ savedGb: 48 }))
    render()
    await settle()
    expect(field().value).toBe('48')
    expect(save().disabled, 'already saved').toBe(true)
    await type('lots')
    expect(field().error).toBe('A number of GB above 0, or empty for Automatic')
    expect(save().disabled).toBe(true)
    await type('32')
    expect(save().disabled).toBe(false)
    save().onClick()
    await settle()
    expect(saved).toEqual([32])
    await type('')
    save().onClick()
    await settle()
    expect(saved).toEqual([32, null])
    expect(field().value).toBe('')
  })

  it('says what the backend said where a save is refused, keeps what was typed, and stops saying it once that is changed', async () => {
    api.saveBudget = () => Promise.reject(new Error('this server has nowhere to save settings'))
    render()
    await settle()
    await type('32')
    save().onClick()
    await settle()
    expect(field().error).toBe('this server has nowhere to save settings')
    expect(field().value).toBe('32')
    await type('33')
    expect(field().error, 'gone once the budget is changed').toBeUndefined()
  })

  it('can\'t be changed where the property or environment sets the budget', async () => {
    api.memorySettings = () => Promise.resolve(memory({ budgetBytes: 12 * GB, source: 'environment', savedGb: 48 }))
    render()
    await settle()
    expect(field().disabled).toBe(true)
    expect(save().disabled).toBe(true)
  })
})
