import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AnatomyView } from './Anatomy'
import { planFinetune } from './api'
import { layout } from './anatomy'
import { LTX_PLAN, LTX_TUNE } from './anatomyFixtures'
import { BASE_CHOICE, choiceOptions, choose, chosenValue, repoOf } from './finetune'

const part = (id: string) => LTX_PLAN.parts.find(p => p.id === id)!
const ASK = { base: 'ltx-2.5-distilled', repo: 'someone/ltx-2.5-tune', variant: null, keep: [] as string[] }

describe('a part\'s choices', () => {
  it('lists the repo\'s files for it, one that doesn\'t fit held back with why, then the base set\'s', () => {
    const options = choiceOptions(part('diffusion_model'), 'ltx-2.5-distilled')
    expect(options.map(o => [o.value, o.label, o.disabled ?? false])).toEqual([
      ['q8_0', 'Q8_0', false], ['q4_k_m', 'Q4_K_M', false], ['fp8', 'fp8', true], [BASE_CHOICE, 'The base set’s', false],
    ])
    expect(options[2]?.description).toBe('Made for LTX-2, not LTX-2.5: its blocks have other shapes')
    expect(options[3]?.description).toBe('Keeps ltx-2.5-distilled’s own file')
  })

  it('has the plan\'s file chosen, or the base set\'s where it is kept or the repo has none chosen', () => {
    expect(chosenValue(part('diffusion_model'), [])).toBe('q8_0')
    expect(chosenValue(part('diffusion_model'), ['diffusion_model'])).toBe(BASE_CHOICE)
    expect(chosenValue(part('upscaler'), [])).toBe(BASE_CHOICE)
    expect(chosenValue({ id: 'x', choices: part('diffusion_model').choices, chosen: null, from: 'fine-tune' }, [])).toBeNull()
  })

  it('asks for that variant when one is chosen, and keeps the base set\'s part when that is', () => {
    expect(choose(ASK, 'diffusion_model', 'q4_k_m')).toEqual({ ...ASK, variant: 'q4_k_m' })
    const kept = choose(ASK, 'vae', BASE_CHOICE)
    expect(kept.keep).toEqual(['vae'])
    expect(choose(kept, 'vae', BASE_CHOICE).keep).toEqual(['vae'])
    expect(choose(kept, 'vae', 'q8_0')).toEqual({ ...ASK, variant: 'q8_0', keep: [] })
  })
})

it('holds back a file no variant names alone, unless it is the one chosen', () => {
  const fp8 = { repo: 'r', file: 'a/fp8.safetensors', variant: null, precision: 'fp8', sizeBytes: 1, fits: true, why: null }
  const other = { ...fp8, file: 'a/fp8_e4m3fn.safetensors', precision: 'fp8_e4m3fn' }
  const options = choiceOptions({ choices: [fp8, other], chosen: 'a/fp8.safetensors' }, 'set')
  expect(options.map(o => o.disabled ?? false)).toEqual([false, true, false])
  expect(options[1]?.description).toContain('no variant names it alone')
})

describe('the repo typed', () => {
  it('takes owner/name or its page, and nothing else', () => {
    expect(repoOf(' someone/ltx-2.5-tune ')).toBe('someone/ltx-2.5-tune')
    expect(repoOf('https://huggingface.co/someone/ltx-2.5-tune/tree/main/split')).toBe('someone/ltx-2.5-tune')
    expect([repoOf('someone'), repoOf(''), repoOf('a/b/c')]).toEqual([null, null, null])
  })
})

describe('a plan on the plate', () => {
  const onChoose = vi.fn()
  const html = renderToStaticMarkup(createElement(AnatomyView, { anatomy: LTX_PLAN, width: 1180, choose: { keep: [], base: 'ltx-2.5-distilled', onChoose } }))

  it('gives each part the repo has files for its choices in its note, and none to a part it hasn\'t', () => {
    expect(html.match(/class="desk-radiogroup"/g)).toHaveLength(2)
    expect(html).toMatch(/<legend[^>]*>Diffusion model file<\/legend>/)
    expect(html).not.toContain('Upscaler file')
  })

  it('makes its notes\' bands tall enough for the choices', () => {
    expect(layout(LTX_PLAN, 1180).height).toBeGreaterThan(layout(LTX_TUNE, 1180).height + 3 * 40)
  })
})

describe('asking for a plan', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('posts the base, the repo, the variant once chosen, and the parts kept', async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify(LTX_PLAN)))
    vi.stubGlobal('fetch', fetch)
    await planFinetune(ASK)
    await planFinetune({ ...ASK, variant: 'q4_k_m', keep: ['vae'] })
    const bodies = fetch.mock.calls.map(c => JSON.parse(String((c as unknown as [string, RequestInit])[1].body)))
    expect(bodies).toEqual([{ base: 'ltx-2.5-distilled', repo: 'someone/ltx-2.5-tune', keep: [] }, { base: 'ltx-2.5-distilled', repo: 'someone/ltx-2.5-tune', variant: 'q4_k_m', keep: ['vae'] }])
  })

  it('throws the backend\'s words when it can\'t plan at all', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'No repo someone/none' }), { status: 404 })))
    await expect(planFinetune(ASK)).rejects.toThrow('No repo someone/none')
  })
})
