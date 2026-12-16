import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AnatomyView, FinetunePlan, refusedLabel } from './Anatomy'
import { PlanFooter, browsedRepos, planKey, pullAfter, pullEnded, pulledWords, shownPlan } from './Finetune'
import type { Pull } from './Finetune'
import { browseFinetunes, planFinetune } from './api'
import { NOTE_GAP, drawn, layout } from './anatomyLayout'
import { LTX_PLAN, LTX_SET, LTX_TUNE, QWEN } from './anatomyFixtures'
import { BASE_CHOICE, browseSummary, browseWords, choiceOptions, choose, chosenValue, countWords, offersFinetune, repoOf, repoToRead, stillListed, termsWords } from './finetuneChoices'
import { localDownloads } from './modelDownloads'

const part = (id: string) => LTX_PLAN.parts.find(p => p.id === id)!
const ASK = { base: 'ltx-2.5-distilled', repo: 'someone/ltx-2.5-tune', variant: null, keep: [] as string[] }

describe('a part\'s choices', () => {
  it('lists the repo\'s files that can be used, then the base set\'s, and folds one that doesn\'t fit away with why', () => {
    const { options, refused } = choiceOptions(part('diffusion_model'), 'ltx-2.5-distilled')
    expect(options.map(o => [o.value, o.label, o.disabled ?? false])).toEqual([
      ['q8_0', 'Q8_0', false], ['q4_k_m', 'Q4_K_M', false], [BASE_CHOICE, 'The base set’s', false],
    ])
    expect(options[2]?.description).toBe('Keeps ltx-2.5-distilled’s own file')
    expect(refused).toEqual([{ file: 'split/diffusion_models/ltx-2.5-22b-distilled-tune-fp8.safetensors', label: 'fp8', why: 'Made for LTX-2, not LTX-2.5: its blocks have other shapes' }])
  })

  it('keeps a file that doesn\'t fit in the list while it is the one chosen, held back with why', () => {
    const { options, refused } = choiceOptions(part('diffusion_model'), 'ltx-2.5-distilled', 'fp8')
    expect(options.map(o => [o.value, o.disabled ?? false])).toEqual([['q8_0', false], ['q4_k_m', false], ['fp8', true], [BASE_CHOICE, false]])
    expect(options[2]?.description).toBe('Made for LTX-2, not LTX-2.5: its blocks have other shapes')
    expect(refused).toEqual([])
  })

  it('says why a file can\'t be used as a sentence of its own, as the backend writes it to follow a file\'s name', () => {
    const misfit = { repo: 'r', file: 'a/te.safetensors', variant: 'fp8', precision: 'fp8', sizeBytes: 1, fits: false, why: 'its header can’t be read' }
    expect(choiceOptions({ choices: [misfit], chosen: null }, 'set').refused[0]?.why).toBe('Its header can’t be read')
  })

  it('has the plan\'s file chosen, or the base set\'s where it is kept or the repo has none chosen', () => {
    expect(chosenValue(part('diffusion_model'), [])).toBe('q8_0')
    expect(chosenValue(part('diffusion_model'), ['diffusion_model'])).toBe(BASE_CHOICE)
    expect(chosenValue(part('upscaler'), [])).toBe(BASE_CHOICE)
    expect(chosenValue({ id: 'x', choices: part('diffusion_model').choices, chosen: null, from: 'fine-tune' }, [])).toBeNull()
  })

  it('asks for that variant when one is chosen, and keeps the base set\'s part when that is', () => {
    expect(choose(ASK, part('diffusion_model'), 'q4_k_m')).toEqual({ ...ASK, variant: 'q4_k_m' })
    const kept = choose(ASK, part('vae'), BASE_CHOICE)
    expect(kept.keep).toEqual(['vae'])
    expect(choose(kept, part('vae'), BASE_CHOICE).keep).toEqual(['vae'])
    expect(choose(kept, part('vae'), 'q8_0')).toEqual({ ...ASK, variant: 'q8_0', keep: [] })
  })
})

it('lets a kept part with one file no variant names take that file again, without asking for it as a variant', () => {
  // kept, the plan chooses none of the repo's files for the part (fornax4j#899): its only file must still be pickable
  const only = { repo: 'r', file: 'a/tune.safetensors', variant: null, precision: 'bf16', sizeBytes: 1, fits: true, why: null }
  const vae = { id: 'vae', choices: [only], chosen: null }
  expect(choiceOptions(vae, 'set').options.map(o => o.disabled ?? false)).toEqual([false, false])
  const kept = { ...ASK, variant: 'q8_0', keep: ['vae'] }
  expect(choose(kept, vae, 'a/tune.safetensors')).toEqual({ ...kept, keep: [] })
})

it('folds away a file no variant names alone, unless it is the one chosen', () => {
  const fp8 = { repo: 'r', file: 'a/fp8.safetensors', variant: null, precision: 'fp8', sizeBytes: 1, fits: true, why: null }
  const other = { ...fp8, file: 'a/fp8_e4m3fn.safetensors', precision: 'fp8_e4m3fn' }
  const { options, refused } = choiceOptions({ choices: [fp8, other], chosen: 'a/fp8.safetensors' }, 'set')
  expect(options.map(o => o.value)).toEqual(['a/fp8.safetensors', BASE_CHOICE])
  expect(refused.map(r => [r.label, r.why])).toEqual([['fp8_e4m3fn', 'No variant names it alone, so it can’t be picked here']])
})

it('keeps a file no variant names alone in the list while it is the one chosen, held back with why', () => {
  const fp8 = { repo: 'r', file: 'a/fp8.safetensors', variant: null, precision: 'fp8', sizeBytes: 1, fits: true, why: null }
  const other = { ...fp8, file: 'a/fp8_e4m3fn.safetensors', precision: 'fp8_e4m3fn' }
  const { options, refused } = choiceOptions({ choices: [fp8, other], chosen: 'a/fp8.safetensors' }, 'set', 'a/fp8_e4m3fn.safetensors')
  expect(options.map(o => [o.value, o.disabled ?? false])).toEqual([['a/fp8.safetensors', false], ['a/fp8_e4m3fn.safetensors', true], [BASE_CHOICE, false]])
  expect(options[1]?.description).toBe('No variant names it alone, so it can’t be picked here')
  expect(refused).toEqual([])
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

  it('names a folded file once where it has no precision to go by', () => {
    const plain = { repo: 'r', file: 'a/odd.bin', variant: null, precision: null, sizeBytes: 1, fits: false, why: 'its header can’t be read' }
    const parts = LTX_PLAN.parts.map(p => (p.id === 'upscaler' ? { ...p, choices: [plain] } : p))
    const out = renderToStaticMarkup(createElement(AnatomyView, { anatomy: { ...LTX_PLAN, parts }, width: 1180, choose: { keep: [], base: 'ltx-2.5-distilled', onChoose } }))
    expect(out.match(/odd\.bin/g)).toHaveLength(1)
  })

  it('folds the files that can\'t be used under the part\'s choices, counted', () => {
    expect(html).toContain('1 file that can’t be used here')
    expect(refusedLabel([{ file: 'a', label: 'a', why: 'w' }, { file: 'b', label: 'b', why: 'w' }])).toBe('2 files that can’t be used here')
  })

  describe('its notes as drawn (#296)', () => {
    const ids = drawn(LTX_PLAN).map(p => p.id)
    const plain = layout(LTX_PLAN, 1280)
    const row0 = plain.parts.filter(p => p.row === 0).map(p => p.part.id)
    const below = plain.parts.filter(p => p.row > 0)

    it('makes the band above as tall as its tallest note, so none reaches over the header', () => {
      const tall = new Map(ids.map(id => [id, id === row0[0] ? 900 : 40]))
      const plate = layout(LTX_PLAN, 1280, 1, undefined, tall)
      expect(plate.bands.aboveBottom - 900).toBeGreaterThanOrEqual(NOTE_GAP)
      for (const p of plate.parts.filter(q => q.row === 0)) expect(p.box.y).toBeGreaterThan(plate.bands.aboveBottom)
    })

    it('stacks the notes below in a column under each other, and ends the plate under the last', () => {
      const h = new Map(ids.map(id => [id, 300]))
      const plate = layout(LTX_PLAN, 1280, 1, undefined, h)
      const byCol = new Map<number, number[]>()
      for (const p of plate.parts.filter(q => q.row > 0)) byCol.set(p.col, [...(byCol.get(p.col) ?? []), p.note.anchor.y])
      for (const tops of byCol.values()) {
        const sorted = [...tops].sort((x, y) => x - y)
        sorted.slice(1).forEach((t, i) => expect(t - sorted[i]!).toBe(300 + NOTE_GAP))
        expect(plate.height).toBeGreaterThanOrEqual(sorted.at(-1)! + 300)
      }
      expect(below.length).toBeGreaterThan(0)
    })

    it('keeps the band above at least the text-scaled note band where the notes drawn are short', () => {
      const short = new Map(ids.map(id => [id, 10]))
      expect(layout(LTX_PLAN, 1280, 1.5, undefined, short).bands.aboveBottom).toBe(Math.round(104 * 1.5) - 24)
      expect(layout(LTX_PLAN, 1280, 1, undefined, short).bands.aboveBottom).toBe(104 - 24)
    })

    it('keeps the estimate until the notes are drawn', () => {
      expect(layout(LTX_PLAN, 1280, 1, undefined, undefined)).toEqual(plain)
    })
  })

  it('makes no room for choices where the repo has none for any part', () => {
    expect(layout({ ...LTX_TUNE, parts: LTX_TUNE.parts.map(p => ({ ...p, choices: [] })) }, 1180).height).toBe(layout(LTX_TUNE, 1180).height)
  })
})

describe('the base set, as a plan names it', () => {
  // the window asks by Studio's id for the set (`video:ltx-2.5-distilled`); a person reads the set's name or its alias
  it('names the base set by the plan\'s alias in each part\'s base choice, not Studio\'s kind-prefixed id', () => {
    const html = renderToStaticMarkup(createElement(AnatomyView, { anatomy: LTX_PLAN, width: 1180, choose: { keep: [], base: 'video:ltx-2.5-distilled', onChoose: () => {} } }))
    expect(html).toContain('Keeps ltx-2.5-distilled’s own file')
    expect(html).not.toContain('video:ltx-2.5-distilled')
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

describe('offering a fine-tune', () => {
  it('is for a catalogue set, where models can be got', () => {
    expect(offersFinetune(LTX_SET, { on: localDownloads })).toBe(true)
    expect([offersFinetune(LTX_TUNE, { on: localDownloads }), offersFinetune(QWEN, { on: localDownloads })]).toEqual([false, false])
  })

  it('is not where Get models is off (hosted, or a server that manages its own models), or not yet known', () => {
    expect(offersFinetune(LTX_SET, { off: null })).toBe(false)
    expect(offersFinetune(LTX_SET, { off: 'The server manages its own models' })).toBe(false)
    expect(offersFinetune(LTX_SET, null)).toBe(false)
  })
})

describe('a pull', () => {
  const idle: Pull = { state: 'idle' }
  it('follows the stream\'s progress, error and done, and ignores other events', () => {
    const progress = { bytesDone: 1, bytesTotal: 2 }
    const going = pullAfter(idle, { event: 'progress', data: progress })
    expect(going).toEqual({ state: 'pulling', progress })
    expect(pullAfter(going, { event: 'ping', data: {} })).toBe(going)
    expect(pullAfter(going, { event: 'error', data: { message: 'disk full' } })).toEqual({ state: 'failed', why: 'disk full' })
    expect(pullAfter(going, { event: 'done', data: {} })).toEqual({ state: 'done', name: null })
    expect(pullAfter(going, { event: 'done', data: { id: 'x', files: {}, name: 'ink-tune' } })).toEqual({ state: 'done', name: 'ink-tune' })
    expect(pullAfter(going, { event: 'done', data: { name: 7 } })).toEqual({ state: 'done', name: null })
    expect(pullAfter(going, { event: 'done', data: { name: '  ' } })).toEqual({ state: 'done', name: null })
    expect(pullAfter(going, { event: 'done', data: null })).toEqual({ state: 'done', name: null })
    expect(pullAfter(going, { event: 'done', data: 'done' })).toEqual({ state: 'done', name: null })
  })

  it('fails when the stream ends with it still going, and leaves a finished pull as it was', () => {
    expect(pullEnded({ state: 'pulling', progress: null })).toMatchObject({ state: 'failed' })
    const done: Pull = { state: 'done', name: null }
    expect(pullEnded(done)).toBe(done)
  })
})

describe('under a plan', () => {
  const foot = (plan: typeof LTX_PLAN) => renderToStaticMarkup(createElement(PlanFooter, { plan, stale: false, onBack: () => {} }))
  const pull = (html: string) => html.match(/<button[^>]*>Pull<\/button>/)?.[0] ?? ''

  it('asks for the fine-tune\'s licence as its card states it, and holds Pull until it is accepted', () => {
    const html = foot(LTX_PLAN)
    expect(html).toContain('I accept this fine-tune’s licence')
    expect(html).toContain('LTX-2 Community License, as its card states it. Studio accepts nothing for you.')
    expect(html).not.toContain('gated')
    expect(pull(html)).toContain('disabled')
  })

  it('says where the card states no licence, and where the repo is gated', () => {
    const html = foot({ ...LTX_PLAN, license: null, gated: true })
    expect(html).toContain('Its card states no licence: ticking this says you have read the card and accept its terms. Studio accepts nothing for you.')
    expect(html).toContain('Its repo is gated: the Hugging Face token it is downloaded with (on a server, the server’s) must be able to read it.')
  })

  it('offers no licence and no Pull for a refused plan, only the way back', () => {
    const html = foot({ ...LTX_PLAN, reference: null, keep: null, refusal: { reason: 'SEVERAL_VARIANTS', message: 'Choose one' } })
    expect(html).not.toContain('I accept')
    expect(pull(html)).toContain('disabled')
    expect(html).toMatch(/<button[^>]*>Back to the set<\/button>/)
  })
})

describe('the plan on the plate, as the choices change', () => {
  it('holds Pull while the last plan stands in for one being read, or one that failed to be read', () => {
    expect(shownPlan({ state: 'read', plan: LTX_PLAN, ask: ASK }, ASK)).toEqual({ plan: LTX_PLAN, current: true })
    expect(shownPlan({ state: 'reading', last: LTX_PLAN }, ASK)).toEqual({ plan: LTX_PLAN, current: false })
    expect(shownPlan({ state: 'failed', why: 'gone', last: LTX_PLAN }, ASK)).toEqual({ plan: LTX_PLAN, current: false })
    const html = renderToStaticMarkup(createElement(PlanFooter, { plan: LTX_PLAN, stale: true, onBack: () => {} }))
    expect(html.match(/<button[^>]*>Pull<\/button>/)?.[0]).toContain('disabled')
  })

  it('holds Pull on a plan read for an earlier ask, before the read of the new one begins', () => {
    // the render after a choice comes before the effect that starts reading it: the plan on hand answers the old ask
    const chosen = choose(ASK, part('diffusion_model'), 'q4_k_m')
    expect(shownPlan({ state: 'read', plan: LTX_PLAN, ask: ASK }, chosen)).toEqual({ plan: LTX_PLAN, current: false })
  })

  it('shows the variant chosen in its part\'s note while the plan for it is read, not the last plan\'s', () => {
    const diffusion = part('diffusion_model')
    expect(chosenValue(diffusion, [], null)).toBe('q8_0')
    expect(chosenValue(diffusion, [], 'q4_k_m')).toBe('q4_k_m')
    expect(chosenValue(diffusion, ['diffusion_model'], 'q4_k_m')).toBe(BASE_CHOICE)
    // a part with no file of that variant shows what the plan chose
    expect(chosenValue(part('upscaler'), [], 'q4_k_m')).toBe(BASE_CHOICE)
  })

  it('checks the variant asked for in the part\'s radios, not the one the plan on the plate chose', () => {
    const html = renderToStaticMarkup(createElement(AnatomyView, { anatomy: LTX_PLAN, width: 1180, choose: { keep: [], variant: 'q4_k_m', base: 'ltx-2.5-distilled', onChoose: () => {} } }))
    expect(html.match(/<input[^>]*checked=""[^>]*>/)?.[0]).toContain('value="q4_k_m"')
  })

  it('offers the way back while the first plan is read', () => {
    const html = renderToStaticMarkup(createElement(FinetunePlan, { ask: ASK, setAsk: () => {}, onBack: () => {} }))
    expect(html).toContain('Reading someone/ltx-2.5-tune’s files…')
    expect(html).toMatch(/<button[^>]*>Back to the set<\/button>/)
  })

  it('agrees with the backend: a settled plan chooses, in each part not kept, the file of the variant it was asked for', () => {
    for (const f of ['plan-settled-by-variant-q8_0.json', 'plan-settled-by-variant-and-keep-llm.json']) {
      const plan = JSON.parse(readFileSync(join(__dirname, 'anatomy-real', f), 'utf8')) as typeof LTX_PLAN
      const variant = plan.reference?.split(':').pop() ?? null
      expect(variant).toBe('q8_0')
      for (const p of plan.parts.filter(x => (x.choices?.length ?? 0) > 0)) expect(chosenValue(p, plan.keep ?? [], variant), `${f} ${p.id}`).toBe(chosenValue(p, plan.keep ?? []))
    }
  })

  it('starts the footer again when a part is kept from the base set, though the reference is the same', () => {
    const real = (f: string) => JSON.parse(readFileSync(join(__dirname, 'anatomy-real', f), 'utf8')) as typeof LTX_PLAN
    const all = real('plan-settled-by-variant-q8_0.json')
    const kept = real('plan-settled-by-variant-and-keep-llm.json')
    expect(kept.reference).toBe(all.reference)
    expect(planKey(kept)).not.toBe(planKey(all))
  })
})

describe('browsing the Hub\'s fine-tunes of a set', () => {
  const FOUND = { repo: 'someone/ltx-2.5-tune', downloads: 1234, likes: 5, gated: false, license: 'apache-2.0' }

  it('asks for the set\'s fine-tunes matching the words, and none when there are no words', async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ base: 'ltx-2.5-distilled', repos: [FOUND] })))
    vi.stubGlobal('fetch', fetch)
    expect(await browseFinetunes('ltx-2.5-distilled', 'anime & ink')).toEqual([FOUND])
    await browseFinetunes('video:ltx-2.5', '')
    expect(fetch.mock.calls.map(c => (c as unknown as [string])[0])).toEqual([
      '/api/models/finetune/browse?base=ltx-2.5-distilled&q=anime%20%26%20ink',
      '/api/models/finetune/browse?base=video%3Altx-2.5',
    ])
  })

  it('throws the backend\'s words when the Hub refuses', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'Set HF_TOKEN to search' }), { status: 403 })))
    await expect(browseFinetunes('ltx-2.5-distilled', 'x')).rejects.toThrow('Set HF_TOKEN to search')
  })

  it('searches a pasted repo or page by its owner/name, and words as typed', () => {
    expect(browseWords('https://huggingface.co/someone/ltx-2.5-tune/tree/main')).toBe('someone/ltx-2.5-tune')
    expect(browseWords('  anime ink ')).toBe('anime ink')
    expect(browseWords('')).toBe('')
  })

  it('reads the result chosen, else a pasted repo, and nothing for words alone', () => {
    expect(repoToRead('anime', 'someone/ltx-2.5-tune')).toBe('someone/ltx-2.5-tune')
    expect(repoToRead('someone/other', null)).toBe('someone/other')
    expect(repoToRead('anime ink', null)).toBeNull()
  })

  it('keeps a chosen result only while the results shown list it', () => {
    expect(stillListed('someone/ltx-2.5-tune', [FOUND])).toBe('someone/ltx-2.5-tune')
    expect(stillListed('someone/gone', [FOUND])).toBeNull()
    expect(stillListed(null, [FOUND])).toBeNull()
  })

  it('says counts short, the licence or that the card states none, and a gated repo', () => {
    expect([countWords(950), countWords(1234), countWords(3_400_000)]).toEqual(['950', '1.2K', '3.4M'])
    expect([termsWords(FOUND), termsWords({ license: null, gated: true })]).toEqual(['Licence: apache-2.0', 'No licence stated · Gated'])
  })

  it('says how results are ordered, or why there are none', () => {
    expect(browseSummary([FOUND], 'ink', 'LTX-2.5')).toBe('Most downloaded first.')
    expect(browseSummary([FOUND, { ...FOUND, gated: true }], 'ink', 'LTX-2.5')).toBe('Most downloaded first. A gated repo needs a Hugging Face token that can read it.')
    expect(browseSummary([], 'ink', 'LTX-2.5')).toBe('Hugging Face lists no fine-tune of LTX-2.5 that matches “ink”.')
    expect(browseSummary([], '', 'LTX-2.5')).toBe('Hugging Face lists no fine-tune of LTX-2.5 yet.')
  })

  it('keeps the last results listed while the next words are searched, and none after a failure', () => {
    const read = { state: 'read' as const, words: 'ink', repos: [FOUND] }
    expect(browsedRepos(read)).toEqual([FOUND])
    expect(browsedRepos({ state: 'reading', last: read })).toEqual([FOUND])
    expect(browsedRepos({ state: 'reading', last: null })).toEqual([])
    expect(browsedRepos({ state: 'failed', why: 'offline' })).toEqual([])
  })
})

describe('a fine-tune pulled', () => {
  it('says the name it runs by in Models, or only that it is there where the backend gave none', () => {
    expect(pulledWords('ink-tune')).toBe('Pulled. It’s in Models as “ink-tune”.')
    expect(pulledWords(null)).toBe('Pulled. It’s in Models.')
  })
})
