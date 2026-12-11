import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AddedByYou, addedState } from './AddedByYou'
import type { AddedModel } from './addedModels'
import { AddModel, AddModelBody, canDownload, licenceWords, pinned, refusalWords, totalWords } from './AddModel'
import type { AddStep } from './AddModel'
import type { ModelLookup, PullPlan, PullProgress } from './api'
import { localDownloads, serverDownloads } from './modelDownloads'

const { hooks, asked } = vi.hoisted(() => ({
  // React's hooks as the sheet's own, when it is driven: there is no DOM here for React to do it.
  hooks: { current: null as null | Record<'useState' | 'useMemo' | 'useEffect', (...args: never[]) => unknown> },
  // The Hub's lookups asked, in order, each answered (or not) by the test.
  asked: [] as { name: string; answer: (l: unknown) => void }[],
}))
vi.mock('react', async original => {
  const react = await original<Record<string, (...args: never[]) => unknown>>()
  const own = (name: 'useState' | 'useMemo' | 'useEffect') => (...args: never[]) => (hooks.current ?? react)[name]!(...args)
  return { ...react, useState: own('useState'), useMemo: own('useMemo'), useEffect: own('useEffect') }
})
vi.mock('./api', async original => ({
  ...await original<object>(),
  lookupModel: (name: string) => new Promise(answer => asked.push({ name, answer })),
}))

const SERVER = 'https://fornax.example:8443'

const lookup = (l: Partial<ModelLookup> = {}): ModelLookup => ({
  id: 'acme/tiny-GGUF:Q4_K_M', repo: 'acme/tiny-GGUF', revision: null, commit: '0'.repeat(40),
  files: [{ path: 'tiny-Q4_K_M.gguf', size: 600 * 2 ** 20 }], bytesTotal: 600 * 2 ** 20, cardUrl: 'https://huggingface.co/acme/tiny-GGUF',
  license: 'apache-2.0', licenseLink: null, gated: false, architecture: 'llama', ...l,
})
const plan = (p: Partial<PullPlan> = {}): PullPlan => ({
  id: 'acme/tiny-GGUF:Q4_K_M', complete: false, bytesToDownload: 600 * 2 ** 20, bytesTotal: 600 * 2 ** 20, freeBytes: 10 * 2 ** 30,
  license: null, gated: false, ...p,
})
const read = (l: Partial<ModelLookup> = {}, p: PullPlan | null = plan()): AddStep =>
  ({ step: 'read', ref: 'acme/tiny-GGUF:Q4_K_M', lookup: lookup(l), plan: p, planFailure: null })

const body = (at: AddStep, accepted = false, downloads = localDownloads, problem: string | null = null) => renderToStaticMarkup(createElement(AddModelBody, {
  text: 'acme/tiny-GGUF:Q4_K_M', onText: () => {}, onLook: () => {}, problem, at, accepted, onAccepted: () => {}, downloads, onTokenChanged: () => {},
}))

describe('Download, before a model is added', () => {
  it('is off until the Hub has answered and the licence is ticked', () => {
    expect(canDownload({ step: 'idle' }, true, localDownloads)).toBe(false)
    expect(canDownload({ step: 'asking', ref: 'acme/tiny-GGUF' }, true, localDownloads)).toBe(false)
    expect(canDownload({ step: 'refused', ref: 'acme/tiny-GGUF', failure: { id: 'x', reason: 'NOT_GGUF', message: 'no' } }, true, localDownloads)).toBe(false)
    expect(canDownload(read(), false, localDownloads)).toBe(false)
    expect(canDownload(read({}, null), true, localDownloads)).toBe(false)
    expect(canDownload(read(), true, localDownloads)).toBe(true)
  })

  it('is off when there isn\'t room here, and left to the server there', () => {
    const huge = plan({ bytesToDownload: 20 * 2 ** 30, freeBytes: 2 ** 30 })
    expect(canDownload(read({}, huge), true, localDownloads)).toBe(false)
    expect(canDownload(read({}, plan({ bytesToDownload: -1, freeBytes: -1 })), true, serverDownloads(SERVER))).toBe(true)
  })
})

describe('the sheet\'s intro, before a name is looked up', () => {
  const intro = (html: string) => html.split('class="studio-add-intro')[1]?.split('</ul>')[0] ?? null

  it('says the model\'s own licence applies, what a gated repo needs, and which files come', () => {
    const here = intro(body({ step: 'idle' }))
    for (const said of ['Its own licence applies, not Studio&#x27;s', 'nothing downloads until you accept it', 'terms accepted on its Hugging Face page',
      'href="https://huggingface.co/settings/tokens"', 'HF_TOKEN or your hf login here', '<code>:Q4_K_M</code>', 'the Hugging Face cache here']) {
      expect(here).toContain(said)
    }
  })

  it('with a server, says the lookup here and the server\'s download each need a token that reads it, and where the files go', () => {
    const there = intro(body({ step: 'idle' }, false, serverDownloads(SERVER)))
    // as the gated refusal says (refusalWords): Look up reads the repo from here, then the server downloads it
    expect(there).toContain(`Studio looks it up with HF_TOKEN or your hf login here, and ${SERVER} downloads with its own token, which Studio can’t give it.`)
    expect(there).toContain(`They go to ${SERVER}.`)
  })

  it('gives way once a name is looked up: to the question, what the Hub said, or its refusal', () => {
    expect(intro(body({ step: 'asking', ref: 'acme/x' }))).toBeNull()
    expect(intro(body(read()))).toBeNull()
    expect(intro(body({ step: 'refused', ref: 'acme/x', failure: { id: 'acme/x', reason: 'IO', message: 'down' } }))).toBeNull()
  })
})

describe('what the sheet shows', () => {
  it('the files, their size, the licence as stated, a link to the card, and the tick unticked', () => {
    const html = body(read())
    expect(html).toContain('tiny-Q4_K_M.gguf')
    expect(html).toContain('1 file, 600\u00a0MB')
    expect(html).toContain('apache-2.0')
    expect(html).toContain('href="https://huggingface.co/acme/tiny-GGUF"')
    expect(html).toContain('I accept this model&#x27;s licence')
    expect(html).toMatch(/<input[^>]*type="checkbox"(?![^>]*checked)[^>]*>/)
    expect(html).toContain('600\u00a0MB to download, 10.0\u00a0GB free.')
  })

  it('"Not stated" for a licence the card doesn\'t state, never a guess', () => {
    expect(licenceWords({ license: null })).toBe('Not stated')
    const html = body(read({ license: null }))
    expect(html).toContain('Not stated')
    expect(html).toContain('its card doesn&#x27;t say')
  })

  it('the tick as the person left it', () => {
    expect(body(read(), true)).toMatch(/<input[^>]*type="checkbox"[^>]*checked=""[^>]*>/)
  })

  it('a size the Hub didn\'t give as not given', () => {
    expect(totalWords({ files: [{ path: 'a', size: -1 }, { path: 'b', size: 5 }], bytesTotal: -1 })).toBe('2 files, size not given by Hugging Face')
  })

  it('no room, in words', () => {
    expect(body(read({}, plan({ bytesToDownload: 20 * 2 ** 30, freeBytes: 2 ** 30 })))).toContain('There isn&#x27;t room')
  })

  it('where a server downloads it', () => {
    const html = body(read({}, plan({ bytesToDownload: -1, bytesTotal: -1, freeBytes: -1, server: SERVER })), false, serverDownloads(SERVER))
    expect(html).toContain(`It downloads to ${SERVER}`)
  })

  it('a reference it can\'t take, on the field', () => {
    expect(body({ step: 'idle' }, false, localDownloads, 'Only a model\'s page on https://huggingface.co is read')).toContain('Only a model&#x27;s page')
  })

  it('says, not only shows, the field\'s problem and that the Hub has answered', () => {
    const status = (html: string) => /<div role="status"[^>]*>(.*?)<\/div>/.exec(html)?.[1] ?? ''
    expect(status(body({ step: 'idle' }, false, localDownloads, 'Only a model\'s page'))).toContain('Only a model&#x27;s page')
    expect(status(body(read()))).toContain('What Hugging Face has for acme/tiny-GGUF:Q4_K_M is below')
    expect(status(body({ step: 'idle' }))).toBe('')
  })
})

describe('the reference field (fornax-studio#156)', () => {
  it('offers a server\'s embedding and reranker short names only with a server (#215)', () => {
    expect(body({ step: 'idle' }, false, serverDownloads(SERVER))).toContain('an embedding model&#x27;s or reranker&#x27;s short name, such as bge-m3')
    expect(body({ step: 'idle' })).not.toContain('short name')
  })
})

describe('refusals', () => {
  const failure = (reason: string, message = `${reason} said`) => ({ id: 'acme/x', reason, message, termsUrl: 'https://huggingface.co/acme/x' })

  it('a gated repo says whose sign-in it needs, here or on the server, and links its terms without accepting them', () => {
    const here = refusalWords(failure('ACCESS_DENIED'), localDownloads)
    expect(here.gated).toBe(true)
    expect(here.words).toContain('a token of yours')
    const there = refusalWords(failure('ACCESS_DENIED'), serverDownloads(SERVER))
    expect(there.words).toContain(`${SERVER} downloads with its own token`)
    expect(there.words).toContain('from this computer')
    const html = body({ step: 'refused', ref: 'acme/x', failure: failure('ACCESS_DENIED') }, false, serverDownloads(SERVER))
    expect(html).toContain('href="https://huggingface.co/acme/x"')
    expect(html).not.toContain('type="checkbox"')
  })

  it('a token Hugging Face refused for a repo that needs none says so, not that the repo is gated, and offers to replace it', () => {
    const refused = { id: 'acme/x', reason: 'TOKEN_REFUSED', message: 'Hugging Face refused the token sent for acme/x.' }
    const here = refusalWords(refused, localDownloads)
    expect(here).toMatchObject({ gated: false, token: true })
    expect(here.words).toContain('refused the token Studio sent')
    expect(here.words).toContain('Replace the token, or remove it')
    expect(here.words).not.toContain('Its repo is gated')
    const html = body({ step: 'refused', ref: 'acme/x', failure: refused })
    expect(html).toContain('studio-get-token')
    expect(html).not.toContain('terms')
    // with a server too: the lookup is this computer's, and sends the token Studio keeps, which is what to replace
    expect(refusalWords(refused, serverDownloads(SERVER))).toEqual(here)
    expect(body({ step: 'refused', ref: 'acme/x', failure: refused }, false, serverDownloads(SERVER))).toContain('studio-get-token')
  })

  it('a token refusal links no terms, even when its body carries a termsUrl, and leaves which token and how to remove it to the backend', () => {
    const refused = { id: 'acme/x', reason: 'TOKEN_REFUSED', message: 'Hugging Face refused the token from HF_TOKEN or your hf login.', termsUrl: 'https://huggingface.co/acme/x' }
    const html = body({ step: 'refused', ref: 'acme/x', failure: refused })
    expect(html).toContain('studio-get-token')
    expect(html).not.toContain('href="https://huggingface.co/acme/x"')
    // HF_TOKEN or an hf login can't be forgotten in Studio: the backend's message beneath says how to remove it
    expect(refusalWords(refused, localDownloads).words).not.toContain('forget')
  })

  it('the backend\'s own words for the rest: not GGUF, an architecture, a text encoder, not found, several models', () => {
    for (const reason of ['NOT_GGUF', 'ARCHITECTURE', 'ENCODER', 'NOT_FOUND', 'INVALID']) {
      expect(refusalWords(failure(reason), localDownloads)).toEqual({ gated: false, token: false, words: `${reason} said` })
      expect(body({ step: 'refused', ref: 'acme/x', failure: failure(reason) })).toContain(`${reason} said`)
    }
  })
})

describe('Added by you', () => {
  const m = (extra: Partial<AddedModel> = {}): AddedModel => ({
    ref: 'acme/tiny-GGUF:Q4_K_M', license: 'apache-2.0', licenseLink: 'https://example.com/LICENSE', cardUrl: 'https://huggingface.co/acme/tiny-GGUF',
    files: ['tiny-Q4_K_M.gguf'], server: null, added: '2026-12-07T10:00:00.000Z', kind: null, ...extra,
  })
  const progress = { fraction: 0.25 } as PullProgress

  it('says where each is', () => {
    expect(addedState(m(), progress, undefined, false).words).toBe('Downloading 25%')
    expect(addedState(m(), undefined, { id: 'x', reason: 'IO', message: 'gone' }, false).words).toBe('Failed')
    expect(addedState(m(), undefined, undefined, true).words).toBe('In the cache')
    expect(addedState(m({ server: SERVER }), undefined, undefined, true).words).toBe('On the server')
    expect(addedState(m(), undefined, undefined, false).words).toBe('Not in the cache')
  })

  it('lists each with its licence, its card, and Remove; Get when it isn\'t here', () => {
    const draw = (downloaded: boolean, license: string | null = 'apache-2.0') => renderToStaticMarkup(createElement(AddedByYou, {
      models: [m({ license })], progress: {}, failures: {}, downloaded: () => downloaded, onGet: () => {}, onCancel: () => {}, onRemove: () => {},
    }))
    const html = draw(false)
    expect(html).toContain('Added by you')
    expect(html).toContain('acme/tiny-GGUF:Q4_K_M')
    expect(html).toContain('apache-2.0')
    expect(html).toContain('href="https://huggingface.co/acme/tiny-GGUF"')
    expect(html).toContain('aria-label="Get acme/tiny-GGUF:Q4_K_M"')
    expect(html).toContain('aria-label="Remove acme/tiny-GGUF:Q4_K_M from this list"')
    expect(draw(true)).not.toContain('aria-label="Get ')
    expect(draw(true, null)).toContain('Not stated')
  })

  it('names the model a Cancel is for, as Get and Remove do', () => {
    const html = renderToStaticMarkup(createElement(AddedByYou, {
      models: [m()], progress: { [m().ref]: progress }, failures: {}, downloaded: () => false, onGet: () => {}, onCancel: () => {}, onRemove: () => {},
    }))
    expect(html).toContain('aria-label="Cancel downloading acme/tiny-GGUF:Q4_K_M"')
  })
})

describe('the licence\'s tick, as the sheet is used', () => {
  type Node = { type: unknown; props: Record<string, unknown> & { children?: unknown } }
  let cells: unknown[]
  let tree: unknown
  let added: ModelLookup[]
  let tokenChanges: number
  const render = (initial = '') => {
    const effects: (() => void)[] = []
    let at = 0
    const cell = <T,>(first: () => T) => {
      const i = at++
      if (!(i in cells)) cells[i] = first()
      return i
    }
    hooks.current = {
      useState: (first: unknown) => {
        const i = cell(() => (typeof first === 'function' ? first() : first))
        return [cells[i], (next: unknown) => { cells[i] = typeof next === 'function' ? next(cells[i]) : next }]
      },
      useMemo: (f: () => unknown) => cells[cell(f)],
      useEffect: (f: () => unknown, deps: unknown[]) => {
        const i = cell(() => null)
        const before = cells[i] as unknown[] | null
        if (before && deps.every((d, n) => d === before[n])) return
        cells[i] = deps
        effects.push(() => void f())
      },
    } as never
    tree = AddModel({ downloads: { ...localDownloads, plan: async (name: string) => plan({ id: name }) }, initial, onCancel: () => {}, onAdd: l => added.push(l),
      onTokenChanged: () => { tokenChanges++ } })
    effects.forEach(f => f())
    hooks.current = null
    if (effects.length) render(initial)
  }
  const all = (node: unknown): Node[] => Array.isArray(node) ? node.flatMap(all)
    : node && typeof node === 'object' && 'props' in node
      ? [node as Node, ...Object.values((node as Node).props).flatMap(p => p && typeof p === 'object' ? all(p) : [])] : []
  const sheet = () => all(tree).find(n => n.type === AddModelBody)!.props as Parameters<typeof AddModelBody>[0]
  const download = () => all(tree).find(n => n.props.children === 'Download')!.props as { disabled: boolean; onClick: () => void }
  const settle = async () => { for (let i = 0; i < 5; i++) await new Promise(r => setTimeout(r, 0)) }
  const type = (text: string) => { sheet().onText(text); render() }
  const look = () => { sheet().onLook(); render() }
  const tick = (on = true) => { sheet().onAccepted(on); render() }
  const answer = async (n: number, id: string) => { asked[n]!.answer(lookup({ id })); await settle(); render() }
  const A = 'acme/tiny-GGUF:Q4_K_M'
  const B = 'acme/other-GGUF:Q8_0'

  beforeEach(() => {
    cells = []
    added = []
    tokenChanges = 0
    asked.length = 0
  })

  it('stays off until the person ticks it for what was read, and downloads only that', async () => {
    render()
    type(A)
    look()
    expect(download().disabled).toBe(true)
    await answer(0, A)
    expect(sheet().accepted).toBe(false)
    expect(download().disabled).toBe(true)
    tick()
    expect(download().disabled).toBe(false)
    download().onClick()
    expect(added.map(l => l.id)).toEqual([A])
  })

  it('gives what was read to be added, with the kind the lookup said (fornax-studio#139)', async () => {
    render()
    type(A)
    look()
    asked[0]!.answer(lookup({ id: A, kind: 'embedding' }))
    await settle()
    render()
    tick()
    download().onClick()
    expect(added.map(l => l.kind)).toEqual(['embedding'])
  })

  it('is taken back when the text changes, when it is looked up again, and when the token changes', async () => {
    render()
    type(A)
    look()
    await answer(0, A)
    tick()
    type(A.replace('Q4_K_M', 'Q8_0'))
    expect(sheet().accepted).toBe(false)
    expect(sheet().at.step).toBe('idle')
    expect(download().disabled).toBe(true)
    type(A)
    look()
    await answer(1, A)
    tick()
    look()   // Return in the field, or Look up, again
    expect(sheet().accepted).toBe(false)
    await answer(2, A)
    expect(download().disabled).toBe(true)
    tick()
    sheet().onTokenChanged()
    render()
    expect(sheet().accepted).toBe(false)
    expect(download().disabled).toBe(true)
  })

  it('tells the window when the token changes, so Get models clears its own refusals too (fornax-studio#94)', async () => {
    render()
    type(A)
    look()
    await answer(0, A)
    sheet().onTokenChanged()
    render()
    expect(tokenChanges).toBe(1)
    expect(asked.map(a => a.name)).toEqual([A, A])   // and the sheet looks it up again, with the new token
  })

  it('isn\'t carried to an older reference answering late', async () => {
    render()
    type(A)
    look()
    type(B)
    look()
    await answer(1, B)
    tick()
    await answer(0, A)   // A's answer, after B was asked: dropped
    expect(sheet().at).toMatchObject({ step: 'read', ref: B })
    download().onClick()
    expect(added.map(l => l.id)).toEqual([B])
  })

  it('is the person\'s to give again for a model got again from "Added by you"', async () => {
    render(A)
    expect(asked.map(a => a.name)).toEqual([A])
    await answer(0, A)
    expect(sheet().accepted).toBe(false)
    expect(download().disabled).toBe(true)
  })
})

describe('what downloads', () => {
  it('is the reference looked up, pinned to the commit the Hub showed', () => {
    const c = 'c'.repeat(40)
    expect(pinned(lookup({ commit: c }))).toBe(`acme/tiny-GGUF@${c}:Q4_K_M`)
    expect(pinned(lookup({ id: 'acme/tiny-GGUF@v1:sub/tiny.gguf', commit: c }))).toBe(`acme/tiny-GGUF@${c}:sub/tiny.gguf`)
    expect(pinned(lookup({ id: 'acme/tiny-GGUF', commit: c }))).toBe(`acme/tiny-GGUF@${c}`)
  })
})
