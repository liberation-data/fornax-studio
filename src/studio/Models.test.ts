import { readFileSync } from 'node:fs'
import path from 'node:path'
import { Button } from '@liberation-data/desk/react'
import { createElement, isValidElement } from 'react'
import type { ReactElement, ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ADDED_KEY } from './addedModels'
import type { AddedModel } from './addedModels'
import type { Model, Placement, Status } from './api'
import { GetModels, addedSearchable, offeredSearchable } from './GetModels'
import { FIND_MODELS, ModelLists, Models, NoMatches, detailActions, largerContextStep, referenceIn, sized, stillSizing } from './Models'
import { HOST_SERVER_OFF, modelActions } from './modelActions'
import type { ModelActions } from './modelActions'
import { localDownloads, serverDownloads } from './modelDownloads'
import { UNKNOWN_KIND, segmentsShown } from './modelKinds'
import { matching } from './modelSearch'
import { defaultView, installedOf, modelsTabs } from './modelsTabs'

const { studio } = vi.hoisted(() => ({ studio: { current: {} as Record<string, unknown> } }))
vi.mock('./state', () => ({ useStudio: () => studio.current }))
/** The backend's placement as the window reads it: undefined (not yet read), as a static render has it, unless a test says. */
const { placed, following, again, choice } = vi.hoisted(() => ({
  placed: { current: undefined as Placement | null | undefined }, following: { current: undefined as unknown }, again: { current: undefined as unknown },
  /** The desktop app's server choice, as useServerChoice gives it; null in a browser. */
  choice: { current: null as { seq: number } | null },
}))
vi.mock('./usePlacement', async original => ({ ...(await original<typeof import('./usePlacement')>()), usePlacement: (f?: unknown, a?: unknown) => {
  following.current = f
  again.current = a
  return placed.current
} }))
vi.mock('./ServerChoice', async original => ({ ...(await original<typeof import('./ServerChoice')>()), useServerChoice: () => choice.current }))
/** The props the search field was last drawn with, to type into it and press keys. */
const { field } = vi.hoisted(() => ({ field: { current: {} as { onChange?: (e: unknown) => void; onKeyDown?: (e: unknown) => void; ref?: { current: unknown } } } }))
/** The commands the window last answered, by id. */
const { commands } = vi.hoisted(() => ({ commands: new Map<string, () => void>() }))
/** The props the kinds' segmented control and Get models were last drawn with. */
const { kinds, getModels } = vi.hoisted(() => ({
  kinds: { current: null as { options: { value: string; label: string }[]; value: string; label: string; onChange: (v: string) => void } | null },
  getModels: { current: null as { query?: string; segment?: string; onAdded?: (kind: string | null) => void
    failedOnServer?: (ref: string, kind: string | null) => unknown; onServer?: (ref: string, kind: string | null) => boolean } | null },
}))
/** The props "Add any model…"'s sheet was last drawn with (a Sheet draws nothing outside a browser). */
const { addSheet } = vi.hoisted(() => ({ addSheet: { current: null as { initial?: string } | null } }))
/** The anatomies the detail opened, as (id, name). */
const anatomies = vi.hoisted(() => [] as [string, string][])
vi.mock('./Anatomy', async original => ({ ...(await original<typeof import('./Anatomy')>()), useOpenAnatomy: () => (id: string, name: string) => void anatomies.push([id, name]) }))
vi.mock('./AddModel', async original => {
  const real = await original<typeof import('./AddModel')>()
  return { ...real, AddModel: (props: Parameters<typeof real.AddModel>[0]) => {
    addSheet.current = props
    return createElement(real.AddModel, props)
  } }
})
/** The files on disk as the window reads them (a static render reads nothing), and whether it was told to read them. */
const { filesRead } = vi.hoisted(() => ({ filesRead: { listing: null as import('./api').ModelFilesListing | null, here: null as boolean | null } }))
vi.mock('./FilesOnDisk', async original => {
  const real = await original<typeof import('./FilesOnDisk')>()
  const { fileRows } = await import('./modelFiles')
  return { ...real, useModelFiles: ({ here }: { here?: boolean }) => {
    filesRead.here = here ?? true
    return { read: filesRead.listing !== null, rows: fileRows(filesRead.listing), problem: null, said: null, resuming: {}, resume: () => {}, ask: () => {}, confirm: null }
  } }
})
vi.mock('./GetModels', async original => {
  const real = await original<typeof import('./GetModels')>()
  return { ...real, GetModels: (props: Parameters<typeof real.GetModels>[0]) => {
    getModels.current = props
    return createElement(real.GetModels, props)
  } }
})
/** What the window put in its title bar, and whether it is drawn in a window whose title bar takes it (off a desk, none). */
const { windowNote } = vi.hoisted(() => ({ windowNote: { note: undefined as unknown, inWindow: false } }))
vi.mock('@liberation-data/desk/react', async original => {
  const desk = await original<typeof import('@liberation-data/desk/react')>()
  return { ...desk, useCommand: (id: string, handler: () => void) => {
    commands.set(id, handler)
  }, useWindowNote: (note: unknown) => {
    windowNote.note = note
    return windowNote.inWindow
  }, SegmentedControl: (props: Parameters<typeof desk.SegmentedControl>[0]) => {
    kinds.current = props as unknown as typeof kinds.current
    return createElement(desk.SegmentedControl, props)
  }, TextField: (props: Parameters<typeof desk.TextField>[0]) => {
    field.current = props as typeof field.current
    return createElement(desk.TextField, props)
  } }
})

const model = (id: string, name: string, extra: Partial<Model> = {}) => ({
  id, name, kind: 'chat', engine: 'llama.cpp', available: true, sizeBytes: 1024, parts: [{ role: 'model', repo: `org/${id}`, file: 'f.gguf', present: true }],
  loaded: false, inUse: false, loading: false, stub: false, license: null, loadSeconds: null, ...extra,
}) as Model
const status = (...models: Model[]) => ({ cacheRoot: '/cache', models, stubs: [] }) as unknown as Status
const given = (s: Status | null, failures: ReadonlyMap<string, string> = new Map()) => {
  studio.current = { status: s, problem: null, refresh: () => {}, load: () => {}, unload: () => {}, pin: () => {}, pending: new Set(), failures }
}
const draw = (query: string) => renderToStaticMarkup(createElement(ModelLists, { query, onQuery: () => {} }))
/** The rows of the table with this label. */
const rows = (html: string, label: string) => {
  const table = html.split(`aria-label="${label}"`)[1]?.split('</table>')[0] ?? ''
  return [...table.matchAll(/<tr[^>]*>(.*?)<\/tr>/g)].map(m => m[1] ?? '').filter(r => !r.includes('<th'))
}

beforeEach(() => given(status(model('qwen', 'Qwen3 0.6B'), model('flux', 'FLUX.2 klein', { kind: 'image', engine: 'stable-diffusion.cpp' }))))

describe('the Models window\'s search', () => {
  it('is one labelled field, empty when the window opens, with a live region for its count', () => {
    const html = renderToStaticMarkup(createElement(Models))
    expect(html).toMatch(/<label[^>]*>Search models<\/label>/)
    expect(html).toMatch(/<input[^>]*type="search"[^>]*value=""/)
    expect(html).toMatch(/<p class="studio-sr" role="status"><\/p>/)
    expect(rows(html, 'Models in the cache')).toHaveLength(2)
  })

  it('lists only the cached models that match, and says how many', () => {
    const html = draw('image')
    const shown = rows(html, 'Models in the cache')
    expect(shown).toHaveLength(1)
    expect(shown[0]).toContain('FLUX.2 klein')
    // the catalogue isn't read yet in a static render, so it counts as none
    expect(html).toContain('role="status">1 model matches &#x27;image&#x27;: 0 to get, 1 in the cache.</p>')
  })

  it('says so in the list when none of the cache matches', () => {
    const html = draw('whisper')
    expect(rows(html, 'Models in the cache')).toHaveLength(0)
    expect(html).toContain('None of these match the search.')
  })

  it('tells the window what is typed, and clears it on Esc', () => {
    const onQuery = vi.fn()
    renderToStaticMarkup(createElement(ModelLists, { query: 'qwen', onQuery }))
    field.current.onChange?.({ target: { value: 'qwen chat' } })
    expect(onQuery).toHaveBeenLastCalledWith('qwen chat')
    field.current.onKeyDown?.({ key: 'Escape', preventDefault: () => {}, stopPropagation: () => {} })
    expect(onQuery).toHaveBeenLastCalledWith('')
  })

  it('gives focus back to the field when it clears, as the Clear button that had it goes', () => {
    const onQuery = vi.fn()
    renderToStaticMarkup(createElement(ModelLists, { query: 'flux', onQuery }))
    const focus = vi.fn()
    if (field.current.ref) field.current.ref.current = { focus }
    // Esc and the Clear button share one way to clear; the button's notice isn't drawn in a static render.
    field.current.onKeyDown?.({ key: 'Escape', preventDefault: () => {}, stopPropagation: () => {} })
    expect(onQuery).toHaveBeenLastCalledWith('')
    expect(focus).toHaveBeenCalledOnce()
  })

  it('keeps the list\'s own words for an empty cache', () => {
    given(status())
    expect(draw('qwen')).toContain('Nothing in the cache that Fornax can run yet.')
    // and no detail beside a list with nothing to choose
    expect(draw('')).not.toContain('studio-model-detail')
  })

  it('shows the first model that matches when the chosen one is filtered out, and none when nothing matches', () => {
    given(status(model('chat:a', 'alpha'), model('chat:b', 'beta')))
    expect(draw('beta')).toContain('<h3 class="studio-model-detail-title">beta</h3>')
    expect(draw('gamma')).not.toContain('studio-model-detail')
  })
})

describe('the Models window\'s kinds', () => {
  const drawIn = (query: string, segment?: string, extra: Record<string, unknown> = {}) =>
    renderToStaticMarkup(createElement(ModelLists, { query, onQuery: () => {}, segment, ...extra } as Parameters<typeof ModelLists>[0]))
  const labels = () => kinds.current?.options.map(o => o.label)
  beforeEach(() => {
    kinds.current = null
    given(status(model('qwen', 'Qwen3 0.6B'), model('flux', 'FLUX.2 klein', { kind: 'image', engine: 'stable-diffusion.cpp' }),
      model('whisper', 'Whisper small', { kind: 'transcription', engine: 'whisper.cpp' })))
  })

  it('is a labelled segmented control: All, picked at first, then each kind there is a model of', () => {
    const html = renderToStaticMarkup(createElement(Models))
    expect(html).toContain('role="radiogroup" aria-label="Models by kind"')
    expect(labels()).toEqual(['All', 'Chat', 'Image', 'Audio'])
    expect(kinds.current?.value).toBe('all')
    expect(rows(html, 'Models in the cache')).toHaveLength(3)
  })

  it('isn\'t drawn with no models to sort', () => {
    given(status())
    drawIn('')
    expect(kinds.current).toBeNull()
  })

  it('narrows the list to the segment chosen, and tells the window which is chosen', () => {
    const onSegment = vi.fn()
    const html = drawIn('', 'audio', { onSegment })
    const shown = rows(html, 'Models in the cache')
    expect(shown).toHaveLength(1)
    expect(shown[0]).toContain('Whisper small')
    expect(kinds.current?.value).toBe('audio')
    kinds.current?.onChange('image')
    expect(onSegment).toHaveBeenLastCalledWith('image')
  })

  it('narrows Get models to the same segment and search', () => {
    drawIn('flux', 'image')
    expect(getModels.current).toMatchObject({ query: 'flux', segment: 'image' })
  })

  it('searches every kind while something is typed, each segment counting its matches', () => {
    const html = drawIn('s')
    expect(labels()).toEqual(['All (2)', 'Chat (0)', 'Image (1)', 'Audio (1)'])
    expect(rows(html, 'Models in the cache')).toHaveLength(2)
  })

  it('keeps a search to the segment chosen, and counts across every kind as it does', () => {
    const html = drawIn('s', 'image')
    const shown = rows(html, 'Models in the cache')
    expect(shown).toHaveLength(1)
    expect(shown[0]).toContain('FLUX.2 klein')
    // what is said is of every kind's matches, as the counts are, not of the segment's alone
    expect(html).toContain('role="status">2 models match &#x27;s&#x27;: 0 to get, 2 in the cache.</p>')
  })

  it('goes to All as a search starts, and keeps the segment as it goes on', () => {
    const onSegment = vi.fn()
    drawIn('', 'image', { onSegment })
    field.current.onChange?.({ target: { value: 'f' } })
    expect(onSegment).toHaveBeenLastCalledWith('all')
    drawIn('f', 'image', { onSegment })
    field.current.onChange?.({ target: { value: 'fl' } })
    expect(onSegment).toHaveBeenLastCalledWith('image')
  })

  it('goes to All when "Add any model…" adds one the segment would hide, and stays under All or Chat', () => {
    const onSegment = vi.fn()
    drawIn('', 'image', { onSegment })
    getModels.current?.onAdded?.(null)
    expect(onSegment).toHaveBeenLastCalledWith('all')
    onSegment.mockClear()
    for (const kept of ['all', 'chat']) {
      drawIn('', kept, { onSegment })
      getModels.current?.onAdded?.(null)
    }
    expect(onSegment).not.toHaveBeenCalled()
  })

  it('answers Ctrl+F (⌘F) by focusing the search and selecting what is in it', () => {
    drawIn('qwen')
    const focus = vi.fn()
    const select = vi.fn()
    if (field.current.ref) field.current.ref.current = { focus, select }
    commands.get(FIND_MODELS)?.()
    expect(focus).toHaveBeenCalled()
    expect(select).toHaveBeenCalled()
  })

  it('narrows the list to the models that call tools under Tools, of whichever kind', () => {
    given(status(model('qwen', 'Qwen3 0.6B', { capabilities: ['chat', 'tools'] }), model('gemma', 'Gemma 3', { kind: 'vision', capabilities: ['chat', 'vision', 'tools'] }),
      model('plain', 'Plain chat', { capabilities: ['chat'] })))
    const shown = rows(drawIn('', 'tools'), 'Models in the cache')
    expect(labels()).toEqual(['All', 'Chat', 'Tools', 'Vision'])
    expect(kinds.current?.value).toBe('tools')
    expect(shown.map(r => r.includes('Qwen3 0.6B') || r.includes('Gemma 3'))).toEqual([true, true])
  })

  it('falls back to All when the segment chosen has no models left', () => {
    const html = drawIn('', 'video')
    expect(kinds.current?.value).toBe('all')
    expect(rows(html, 'Models in the cache')).toHaveLength(3)
  })
})

describe('the Models window\'s models added by you', () => {
  const added = (ref: string): AddedModel => ({
    ref, license: 'apache-2.0', licenseLink: null, cardUrl: `https://huggingface.co/${ref.split(':')[0]}`, files: ['tiny-Q4_K_M.gguf'],
    server: null, added: '2026-12-07T10:00:00.000Z', kind: null,
  })
  const mine = [added('acme/tiny-GGUF:Q4_K_M'), added('acme/other-GGUF:Q8_0')]
  const drawIn = (query: string, segment: string) =>
    renderToStaticMarkup(createElement(ModelLists, { query, onQuery: () => {}, segment } as Parameters<typeof ModelLists>[0]))
  beforeEach(() => {
    const store = new Map([[ADDED_KEY, JSON.stringify(mine)]])
    vi.stubGlobal('window', { localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: () => {} } })
    // a cached image and video model, so their segments are on the row
    given(status(model('qwen', 'Qwen3 0.6B'), model('flux', 'FLUX.2 klein', { kind: 'image', engine: 'stable-diffusion.cpp' }),
      model('ltx', 'LTX', { kind: 'video', engine: 'ltx' })))
  })
  afterEach(() => vi.unstubAllGlobals())

  it('are listed under All and Chat, their kind being unknown', () => {
    expect(rows(drawIn('', 'all'), 'Models added by you')).toHaveLength(2)
    expect(rows(drawIn('', 'chat'), 'Models added by you')).toHaveLength(2)
  })

  it('aren\'t listed under any other kind', () => {
    for (const segment of ['image', 'video']) expect(drawIn('', segment)).not.toContain('Models added by you')
  })

  it('are listed under the kind the lookup said: an embedding GGUF under Embedding, not Chat (fornax-studio#139)', () => {
    const store = new Map([[ADDED_KEY, JSON.stringify([added('acme/tiny-GGUF:Q4_K_M'), { ...added('acme/embed-GGUF:Q8_0'), kind: 'embedding' }])]])
    vi.stubGlobal('window', { localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: () => {} } })
    given(status(model('qwen', 'Qwen3 0.6B'), model('bge', 'BGE M3', { kind: 'embedding' })))
    const chat = rows(drawIn('', 'chat'), 'Models added by you')
    expect(chat).toHaveLength(1)
    expect(chat[0]).toContain('acme/tiny-GGUF:Q4_K_M')
    const embedding = rows(drawIn('', 'embedding'), 'Models added by you')
    expect(embedding).toHaveLength(1)
    expect(embedding[0]).toContain('acme/embed-GGUF:Q8_0')
    expect(rows(drawIn('', 'all'), 'Models added by you')).toHaveLength(2)
  })

  it('stay in the segment chosen when one added is of its kind, and go to All when not', () => {
    given(status(model('qwen', 'Qwen3 0.6B'), model('bge', 'BGE M3', { kind: 'embedding' })))
    const onSegment = vi.fn()
    renderToStaticMarkup(createElement(ModelLists, { query: '', onQuery: () => {}, segment: 'embedding', onSegment }))
    getModels.current?.onAdded?.('embedding')
    expect(onSegment).not.toHaveBeenCalled()
    getModels.current?.onAdded?.('chat')
    expect(onSegment).toHaveBeenLastCalledWith('all')
    onSegment.mockClear()
    getModels.current?.onAdded?.(null)
    expect(onSegment, 'a kind the lookup couldn\'t tell is listed under Chat, not Embedding').toHaveBeenLastCalledWith('all')
  })

  it('aren\'t listed under Tools, Studio being told nothing of what they do', () => {
    given(status(model('qwen', 'Qwen3 0.6B', { capabilities: ['chat', 'tools'] })))
    const html = drawIn('', 'tools')
    expect(kinds.current?.value).toBe('tools')
    expect(html).not.toContain('Models added by you')
  })

  it('go to All when added under Tools', () => {
    given(status(model('qwen', 'Qwen3 0.6B', { capabilities: ['chat', 'tools'] })))
    const onSegment = vi.fn()
    renderToStaticMarkup(createElement(ModelLists, { query: '', onQuery: () => {}, segment: 'tools', onSegment }))
    getModels.current?.onAdded?.(null)
    expect(onSegment).toHaveBeenLastCalledWith('all')
  })

  it('are narrowed by the search, as the other lists are', () => {
    const shown = rows(drawIn('tiny', 'all'), 'Models added by you')
    expect(shown).toHaveLength(1)
    expect(shown[0]).toContain('acme/tiny-GGUF:Q4_K_M')
  })

  it('are counted while searching in All and Chat alone, and bring Chat onto the row', () => {
    // what Get models tells the window it offers: the catalogue's sets (none here) and these
    const offered = mine.map(addedSearchable)
    const shown = segmentsShown([{ kind: 'image' }, { kind: 'video' }, ...offered], matching(offered, 'tiny', o => o))
    expect(shown.map(s => [s.value, s.count])).toEqual([['all', 1], ['chat', 1], ['image', 0], ['video', 0]])
    expect(offered.every(o => o.kind === UNKNOWN_KIND)).toBe(true)
  })

  it('are offered, matched and counted while searching by the kind the lookup said (fornax-studio#139)', () => {
    const embed = { ...mine[0]!, ref: 'acme/embed-GGUF:Q8_0', kind: 'embedding' }
    const offered = offeredSearchable([], [embed, ...mine], () => false)
    expect(offered[0]?.kind).toBe('embedding')
    const shown = segmentsShown([{ kind: 'image' }, ...offered], matching(offered, 'acme', o => o))
    expect(shown.map(s => [s.value, s.count])).toEqual([['all', 3], ['chat', 2], ['image', 0], ['embedding', 1]])
    expect(matching(offered, 'embedding', o => o).map(o => o.name)).toEqual(['acme/embed-GGUF:Q8_0'])
  })

  it('aren\'t matched by their unknown kind, Studio\'s word and not theirs, but are by their repo', () => {
    expect(matching(mine, 'unknown', addedSearchable)).toEqual([])
    expect(drawIn('unknown', 'all')).not.toContain('Models added by you')
    expect(matching(mine, 'acme/other-GGUF', addedSearchable)).toEqual([mine[1]])
  })

  it('leave a catalogue set\'s capabilities on what Get models offers, so a set that calls tools brings Tools onto the row', () => {
    const set = { id: 'qwen3', title: 'Qwen3', kind: 'chat', engine: 'llama.cpp', parts: [], license: null, capabilities: ['chat', 'tools'] }
    const offered = offeredSearchable([set as unknown as Parameters<typeof offeredSearchable>[0][number]], mine, () => false)
    expect(segmentsShown(offered, null).map(s => s.value)).toEqual(['all', 'chat', 'tools'])
    expect(segmentsShown(offered, matching(offered, 'qwen', o => o)).map(s => [s.value, s.count])).toEqual([['all', 1], ['chat', 1], ['tools', 1]])
  })

  it('are offered to get until downloaded, then left to the cache to count', () => {
    const downloaded = (m: AddedModel) => m.ref === 'acme/tiny-GGUF:Q4_K_M'
    expect(offeredSearchable([], mine, downloaded).map(o => o.name)).toEqual(['acme/other-GGUF:Q8_0'])
    expect(offeredSearchable([], mine, () => false)).toHaveLength(2)
  })
})

describe('NoMatches', () => {
  /** The Button among an element's children. */
  const button = (node: ReactNode): ReactElement<{ onClick: () => void; children: ReactNode }> | undefined => {
    if (!isValidElement<{ children?: ReactNode }>(node)) return undefined
    if (node.type === Button) return node as ReactElement<{ onClick: () => void; children: ReactNode }>
    return [node.props.children].flat().map(button).find(Boolean)
  }

  it('says nothing matches, and its button clears the search', () => {
    const onClear = vi.fn()
    const notice = NoMatches({ query: 'flux', onClear })
    expect(renderToStaticMarkup(notice)).toContain('No models match &#x27;flux&#x27;.')
    const clear = button(notice)
    expect(clear?.props.children).toBe('Clear the search')
    clear?.props.onClick()
    expect(onClear).toHaveBeenCalledOnce()
    expect(renderToStaticMarkup(notice)).not.toContain('Add any model…')
  })

  it('offers to add the model by its Hugging Face name, given a way to', () => {
    const onAdd = vi.fn()
    const notice = NoMatches({ query: 'acme/tiny-GGUF', onClear: () => {}, onAdd })
    expect(renderToStaticMarkup(notice)).toContain('Not in the catalogue? Add it by its Hugging Face name.')
    const buttons = (node: ReactNode): ReactElement<{ onClick: () => void; children: ReactNode }>[] => {
      if (!isValidElement<{ children?: ReactNode }>(node)) return []
      if (node.type === Button) return [node as ReactElement<{ onClick: () => void; children: ReactNode }>]
      return [node.props.children].flat().flatMap(buttons)
    }
    const add = buttons(notice).find(b => b.props.children === 'Add any model…')
    add?.props.onClick()
    expect(onAdd).toHaveBeenCalledOnce()
  })
})

describe('Add any model…', () => {
  const lists = (getModels: Parameters<typeof ModelLists>[0]['getModels'], query = '') =>
    renderToStaticMarkup(createElement(ModelLists, { query, onQuery: () => {}, getModels }))
  /** The search row's markup: the field and what sits beside it. */
  const searchRow = (html: string) => html.split('class="studio-models-search"')[1]?.split('</div></div>')[0] ?? ''

  /** The window title's markup: the heading "Models", and what sits beside it before the pane's actions. */
  const title = (html: string) => html.split('class="desk-pane-title-text studio-models-title"')[1]?.split('class="desk-pane-title-actions"')[0] ?? ''

  it('is a (+) beside the window\'s title where models can be got, here or on a server, and not where they can\'t (#209)', () => {
    for (const where of [{ on: localDownloads }, { on: serverDownloads('https://fornax.example:8443') }]) {
      const html = lists(where)
      expect(title(html)).toContain('aria-label="Add any model…"')
      expect(title(html), 'its tooltip is its name').toContain('title="Add any model…"')
      expect(searchRow(html), 'no longer beside the search').not.toContain('Add any model…')
      expect(title(html).split('</h2>')[0], 'beside the heading, not in it: the heading is named "Models" alone').toBe('>Models')
    }
    expect(lists({ off: 'Get models is off.' })).not.toContain('Add any model…')
    expect(lists(null)).not.toContain('Add any model…')
  })

  it('is drawn as a plus, the words being its name, and no section title carries it (fornax-studio#162)', () => {
    const html = lists({ on: localDownloads })
    const t = title(html)
    expect(t).toContain('<svg')
    expect(t, 'no visible words beside the plus').not.toMatch(/<button[^>]*>[^<]*Add any model/)
    expect(html, 'not at the far end of a section\'s title').not.toContain('desk-section-actions')
  })

  it('says "Search" with a magnifier inside the field, keeping its example and its label (#209)', () => {
    const row = searchRow(lists({ on: localDownloads }))
    const lead = row.indexOf('class="studio-search-lead" aria-hidden="true"')
    expect(lead, 'drawn before the field, hidden from assistive technology').toBeGreaterThanOrEqual(0)
    expect(lead).toBeLessThan(row.indexOf('<input'))
    expect(row.slice(lead, row.indexOf('<input'))).toMatch(/<svg[\s\S]*<\/svg>Search</)
    expect(row).toContain('placeholder="Name, engine, kind, repo or licence"')
    expect(row).toContain('>Search models</label>')
  })

  it('starts what is typed after "Search" at every text size, which is muted as the example is (#209)', () => {
    // Its words are drawn at Desk's small text, which grows with the text size Appearance chooses: so must the room for them.
    const css = readFileSync(path.join(import.meta.dirname, 'studio.css'), 'utf8')
    expect(css).toMatch(/\.studio-models-search input \{ padding-inline-start: calc\([^;]*var\(--desk-text-scale/)
    expect(css.match(/\.studio-search-lead \{[^}]*\}/)?.[0]).toContain('color: var(--desk-muted);')
  })

  it('opens the sheet with the search when the search is a reference or model page, so it is looked up at once', () => {
    expect(referenceIn('  acme/tiny-GGUF:Q4_K_M ')).toBe('acme/tiny-GGUF:Q4_K_M')
    expect(referenceIn('https://huggingface.co/acme/tiny-GGUF')).toBe('https://huggingface.co/acme/tiny-GGUF')
    expect(referenceIn('tiny model'), 'words, not a reference: the sheet opens empty').toBe('')
    expect(referenceIn('')).toBe('')
  })

  it('doesn\'t reopen a sheet from an ask made before Get models was drawn again (turned off, then on)', () => {
    /** What the sheet was drawn to look up by this first draw, or null if it wasn't drawn. */
    const asked = (addAsk: { text: string; n: number } | null): string | null => {
      addSheet.current = null
      renderToStaticMarkup(createElement(GetModels, { onGot: () => {}, downloads: localDownloads, addAsk }))
      return (addSheet.current as { initial?: string } | null)?.initial ?? null
    }
    expect(asked(null)).toBeNull()
    expect(asked({ text: 'acme/tiny-GGUF:Q4_K_M', n: 1 }), 'an earlier ask, already answered or closed').toBeNull()
  })
})

describe('Load, Unload and Pin', () => {
  const SERVER = 'https://fornax.example:8443'
  const HERE: ModelActions = { load: true, pin: false, note: null }
  const THERE: ModelActions = { load: true, pin: true, note: null }
  beforeEach(() => given(status(model('here', 'here'), model('there', 'there', { loaded: true }))))
  afterEach(() => { placed.current = undefined })
  const drawn = (actions?: ModelActions, hosted = false) =>
    renderToStaticMarkup(createElement(ModelLists, { query: '', onQuery: () => {}, hosted, actions, getModels: null }))

  it('says under a server\'s models how long an unpinned one stays loaded, where the server says (fornax-studio#140)', () => {
    const onServer = (idleMinutes?: number | null): Placement => ({ placement: 'server', server: SERVER, provided: true, valid: true,
      problem: null, local: 'off', features: { load: 'server' }, ...(idleMinutes === undefined ? {} : { idleMinutes }) })
    placed.current = onServer(15)
    expect(drawn(THERE)).toContain('<p class="desk-text-caption desk-text-muted">Unpinned, a model unloads after 15 idle minutes; pin one to keep it loaded.</p>')
    placed.current = onServer(null)
    expect(drawn(THERE), 'a server that never unloads one').not.toContain('unloads after')
    placed.current = onServer()
    expect(drawn(THERE), 'a server that doesn\'t say').not.toContain('unloads after')
    placed.current = onServer(15)
    expect(drawn(HERE), 'nowhere to pin').not.toContain('unloads after')
  })
  /**
   * The shown model's controls, in the detail beside the list: Load or Unload with "disabled" and the title that says
   * why, and the pin switch, on or off.
   */
  const buttons = (html: string) =>
    [...html.matchAll(/(<span title="([^"]*)">)?(<button[^>]*>)(Load…|Load|Unload)<|<button type="button" role="switch"[^>]*aria-checked="(true|false)"[^>]*>/g)]
      .map(m => (m[5] !== undefined
        ? `Pinned ${m[5] === 'true' ? 'on' : 'off'}${/\bdisabled\b/.test(m[0]) ? ' disabled' : ''}`
        : `${m[4]}${/\bdisabled\b/.test(m[3] ?? '') ? ' disabled' : ''}${m[2] ? ` (${m[2]})` : ''}`))

  it('shows the first model beside the list until one is chosen, loaded here with nothing to pin', () => {
    expect(buttons(drawn(HERE))).toEqual(['Load'])
    expect(drawn(HERE)).toContain('<h3 class="studio-model-detail-title">here</h3>')
  })

  it('marks a pinned model with a pin, not a light, and offers its pin in the detail, hosted as not', () => {
    given({ ...status(model('c', 'c', { loaded: true, pinned: true }), model('a', 'a', { parts: [] })), cacheRoot: null, server: SERVER } as unknown as Status)
    for (const hosted of [false, true]) {
      const html = drawn(THERE, hosted)
      expect(buttons(html)).toEqual(['Unload', 'Pinned on'])
      const [pinned, plain] = rows(html, `Models on ${SERVER}`)
      expect(pinned).toContain('aria-label="Pinned"')
      expect(pinned).toContain('data-color="green"')
      expect(plain).not.toContain('aria-label="Pinned"')
      expect(plain).toContain('data-color="off"')
    }
  })

  it('badges a stub in its row, and in its detail', () => {
    given(status(model('s', 's', { stub: true }), model('r', 'r')))
    const html = drawn(HERE)
    const [stub, real] = rows(html, 'Models in the cache')
    expect(stub).toContain('<span class="studio-badge">stub</span>')
    expect(real).not.toContain('studio-badge')
    expect(html).toContain('<h3 class="studio-model-detail-title">s<span class="studio-badge">stub</span></h3>')
  })

  it.each([
    ['embedding', 'qwen3-embedding-0.6b', 'Embedding'],
    ['rerank', 'qwen3-reranker-0.6b', 'Rerank'],
  ] as const)('lists a server\'s %s model as one, its kind beside its name, and offers to load and pin it', (kind, name, word) => {
    const served = model(`${kind}:${name}`, name, { kind, parts: [], defaults: {} })
    given({ ...status(served), cacheRoot: null, server: SERVER } as unknown as Status)
    const html = drawn(THERE, true)
    const [row] = rows(html, `Models on ${SERVER}`)
    expect(row).toContain(name)
    expect(row).toContain(word)
    expect(buttons(html)).toEqual(['Load', 'Pinned off'])
  })

  it.each([['embedding', 'Embedding'], ['rerank', 'Rerank']] as const)('finds a server\'s %s model by its kind', (kind, word) => {
    given({ ...status(model('chat:a', 'a'), model(`${kind}:e`, 'e', { kind })), cacheRoot: null, server: SERVER } as unknown as Status)
    const shown = rows(renderToStaticMarkup(createElement(ModelLists, { query: kind, onQuery: () => {}, actions: THERE, getModels: null })), `Models on ${SERVER}`)
    expect(shown).toHaveLength(1)
    expect(shown[0]).toContain(word)
  })

  it('lights a model still downloading amber and one whose download failed red, saying so in the light\'s words', () => {
    given({ ...status(
      model('down', 'down', { available: false, download: { state: 'downloading', progress: null } }),
      model('fail', 'fail', { available: false, download: { state: 'failed', code: 'x', message: null }, pinned: true }),
    ), cacheRoot: null, server: SERVER } as unknown as Status)
    const html = drawn(THERE)
    const [down, fail] = rows(html, `Models on ${SERVER}`)
    expect(down).toContain('data-color="amber" role="img" aria-label="Downloading…"')
    expect(fail).toContain('data-color="red" role="img" aria-label="Download failed"')
    // the first is shown: Load waits for its files, and says why
    expect(buttons(html)).toEqual([`Load disabled (Still downloading to ${SERVER}: load it once it is there)`, 'Pinned off disabled'])
  })

  it('offers no Load for one of this computer\'s models missing files: Installed doesn\'t list it (#213)', () => {
    given(status(model('gone', 'gone', { available: false })))
    expect(buttons(drawn(HERE))).toEqual([])
  })

  it('marks a model whose load failed on its row, and says why in the backend\'s words in the detail', () => {
    const refused = `the server (${SERVER}): qwen3-4b doesn't fit: it needs 9\u00a0GB, 3\u00a0GB is free`
    given(status(model('here', 'here')), new Map([['here', refused]]))
    const html = drawn(THERE)
    const [row] = rows(html, 'Models in the cache')
    expect(row).toContain('<span class="studio-failure">here</span>')
    expect(row).toContain('data-color="red" role="img" aria-label="In the cache · Failed"')
    expect(html).toContain('<p class="desk-text-caption studio-failure" role="alert">the server (https://fornax.example:8443): qwen3-4b doesn&#x27;t fit')
  })

  it('has no actions, and says why when there is something to say, where the placement takes none', () => {
    expect(buttons(drawn({ load: false, pin: false, note: null }))).toEqual([])
    const html = drawn({ load: false, pin: false, note: `${SERVER} manages its own models` })
    expect(buttons(html)).toEqual([])
    expect(html).toContain(`<p class="studio-get-off desk-text-small desk-text-muted">${SERVER} manages its own models</p>`)
  })

  it('says the host\'s Fornax4j server is off where Load would be, hosted with none; nothing standalone or hosted with one', () => {
    const note = `<p class="studio-get-off desk-text-small desk-text-muted">${HOST_SERVER_OFF}</p>`
    const here = { placement: 'local', server: null, provided: false, valid: true, problem: null, features: { load: 'local' } } as const
    const off = drawn(modelActions({ ...here, local: 'off' }, true, null), true)
    expect(buttons(off)).toEqual([])
    expect(off).toContain(note)
    expect(buttons(drawn(modelActions({ ...here, local: 'on' }, false, null)))).toEqual(['Load'])
    expect(drawn(modelActions({ ...here, local: 'on' }, false, null))).not.toContain(HOST_SERVER_OFF)
    given({ ...status(model('a', 'a')), cacheRoot: null, server: SERVER } as unknown as Status)
    const served = drawn(modelActions({ ...here, placement: 'server', server: SERVER, provided: true, local: 'off', features: { load: 'server' } }, true, SERVER), true)
    expect(buttons(served)).toEqual(['Load', 'Pinned off'])
    expect(served).not.toContain(HOST_SERVER_OFF)
  })

  it('is as it was until the placement is known: here, Load and Unload; hosted, or a server\'s list, none', () => {
    const unknown = (hosted: boolean) => renderToStaticMarkup(createElement(ModelLists, { query: '', onQuery: () => {}, hosted, getModels: null }))
    expect(buttons(unknown(false))).toEqual(['Load'])
    expect(buttons(unknown(true))).toEqual([])
    given({ ...status(model('a', 'a')), cacheRoot: null, server: SERVER } as unknown as Status)
    expect(buttons(unknown(false))).toEqual([])
  })

  it('counts no models to get with Get models off, so a search that matches nothing says so', () => {
    given(status())
    const html = renderToStaticMarkup(createElement(ModelLists, { query: 'whisper', onQuery: () => {}, hosted: true }))
    expect(html).toContain('No models match')
    expect(html).toContain('Nothing in the cache that Fornax can run yet.')
    expect(html).not.toContain('Get one from Get models')
  })
})

describe('Get models, where models run', () => {
  const drawn = (getModels: Parameters<typeof ModelLists>[0]['getModels'], hosted = false) =>
    renderToStaticMarkup(createElement(ModelLists, { query: '', onQuery: () => {}, hosted, getModels }))

  it('is the list to get, wherever the files go', () => {
    expect(drawn({ on: localDownloads })).toContain('Get models')
    expect(drawn({ on: serverDownloads('https://fornax.example') }, true)).toContain('Get models')
  })

  it('is a line saying who manages the models when it is off, and counts nothing to get', () => {
    const off = 'https://fornax.example manages its own models: it doesn\'t download them on request.'
    const html = drawn({ off }, true)
    expect(html).not.toContain('Get models')
    expect(html).toContain(`<p class="studio-get-off desk-text-small desk-text-muted">${off.replace("'", '&#x27;')}</p>`)
  })

  it('points an empty cache at Get models only where it is drawn', () => {
    given(status())
    expect(drawn({ on: serverDownloads('https://fornax.example') }, true)).toContain('Get one from Get models')
    expect(drawn({ off: 'https://fornax.example manages its own models' })).not.toContain('Get one from Get models')
  })

  it('is nothing while it isn\'t known', () => {
    expect(drawn(null, true)).not.toContain('Get models')
    expect(drawn(null, true)).not.toContain('studio-get-off')
  })
})

describe('the Installed and Get models tabs (#213)', () => {
  const drawn = (getModels: Parameters<typeof ModelLists>[0]['getModels'] = { on: localDownloads }, hosted = false, query = '') =>
    renderToStaticMarkup(createElement(ModelLists, { query, onQuery: () => {}, hosted, getModels }))
  /** The tabs' names, in order, and which is chosen (Desk 0.85 puts each name in a span of its own, desk#430). */
  const tabs = (html: string) => [...html.matchAll(/<button[^>]*role="tab"[^>]*aria-selected="(true|false)"[^>]*>(?:<span class="desk-tab-label"[^>]*>)?([^<]*)</g)]
    .map(m => `${m[2]}${m[1] === 'true' ? ' (chosen)' : ''}`)
  /** Each tab's body, in order, and whether it is hidden. */
  const bodies = (html: string) => html.split('class="studio-tab"').slice(1)
  afterEach(() => { filesRead.listing = null })

  it('puts Installed first and chosen, then Get models, on a tab row of their own', () => {
    const html = drawn()
    expect(tabs(html)).toEqual(['Installed (chosen)', 'Get models'])
    expect(html).toContain('role="tablist" aria-label="Models window"')
    expect(html, 'the row stays put while a tab scrolls beneath it').toContain('class="desk-tabs studio-models-tabs"')
    const [installed, get] = bodies(html)
    expect(installed).toMatch(/^>/)
    expect(installed).toContain('Models in the cache')
    expect(get, 'Get models is kept mounted, hidden').toMatch(/^ hidden="">/)
    expect(get).toContain('>Catalogue<')
  })

  it('opens on Get models when nothing is installed, and on Installed until the status is read', () => {
    given(status())
    expect(tabs(drawn())).toEqual(['Installed', 'Get models (chosen)'])
    given(null)
    expect(tabs(drawn())).toEqual(['Installed (chosen)', 'Get models'])
  })

  it('lists, counts and opens by only what is installed: a preset with none or some of its files is Get models\' to offer', () => {
    const none = model('image:flux', 'Flux', { kind: 'image', available: false, sizeBytes: 0,
      parts: [{ role: 'model', repo: 'o/flux', file: 'f.gguf', present: false }] })
    const some = model('vision:qv', 'Qwen VL', { kind: 'vision', available: false,
      parts: [{ role: 'model', repo: 'o/qv', file: 'm.gguf', present: true }, { role: 'mmproj', repo: 'o/qv', file: 'p.gguf', present: false }] })
    given(status(model('chat:a', 'Alpha'), none, some))
    const html = drawn()
    expect(rows(bodies(html)[0] ?? '', 'Models in the cache').map(r => r.includes('Alpha'))).toEqual([true])
    expect(bodies(html)[0]).not.toContain('Missing files')
    expect(rows(bodies(drawn(undefined, false, 'qwen'))[0] ?? '', 'Models in the cache'), 'a search finds none of them on Installed').toEqual([])
    given(status(none, some))
    expect(tabs(drawn()), 'nothing installed').toEqual(['Installed', 'Get models (chosen)'])
    expect(bodies(drawn())[0]).toContain('Nothing in the cache that Fornax can run yet.')
  })

  it('keeps a server\'s download, under way or failed, on its first tab, but not a model it lists with files missing', () => {
    const SERVER = 'https://fornax.example:8443'
    given({ ...status(model('chat:a', 'Alpha'), model('chat:d', 'Down', { available: false, download: { state: 'downloading', progress: null } }),
      model('chat:m', 'Missing', { available: false })), cacheRoot: null, server: SERVER } as unknown as Status)
    const listed = rows(drawn({ on: serverDownloads(SERVER) }, true), `Models on ${SERVER}`)
    expect(listed.map(r => /Alpha|Down|Missing/.exec(r)?.[0])).toEqual(['Alpha', 'Down'])
  })

  it('reads "On server" for the first tab with a server', () => {
    given({ ...status(model('a', 'a')), cacheRoot: null, server: 'https://fornax.example:8443' } as unknown as Status)
    expect(tabs(drawn({ on: serverDownloads('https://fornax.example:8443') }, true))).toEqual(['On server (chosen)', 'Get models'])
  })

  it('shares one filter row, the kinds and the search, above both tabs\' bodies', () => {
    given(status(model('chat:a', 'a'), model('image:b', 'b', { kind: 'image' })))
    const html = drawn()
    const first = html.indexOf('class="studio-tab"')
    expect(html.slice(0, first)).toContain('Models by kind')
    expect(html.slice(0, first)).toContain('Search models')
    expect(html.match(/Search models/g), 'one search').toHaveLength(1)
  })

  it('has no tab row where models can\'t be got: hosted with none, off, or not known yet', () => {
    expect(tabs(drawn(null, true)), 'hosted, nothing known').toEqual([])
    expect(tabs(drawn({ off: 'https://fornax.example manages its own models' }, true)), 'off').toEqual([])
    expect(drawn(null, true)).toContain('Models in the cache')
  })

  it('reads the files on disk only where they are this computer\'s', () => {
    drawn()
    expect(filesRead.here).toBe(true)
    drawn({ on: serverDownloads('https://fornax.example') }, true)
    expect(filesRead.here, 'hosted').toBe(false)
    given({ ...status(model('a', 'a')), cacheRoot: null, server: 'https://fornax.example:8443' } as unknown as Status)
    drawn()
    expect(filesRead.here, 'with a server').toBe(false)
  })

  it('lists an installed model\'s files in its detail, by repo, each with its size and Delete', () => {
    given(status(model('chat:qwen', 'Qwen3 4B', { parts: [{ role: 'model', repo: 'o/qwen', file: 'q.gguf', present: true }] })))
    filesRead.listing = { onServer: false, files: [
      { repo: 'o/qwen', file: 'q.gguf', size: 3 * 2 ** 30, state: 'ready', reason: null },
      { repo: 'o/qwen', file: 'README.md', size: 7, state: 'ready', reason: null },
      { repo: 'o/other', file: 'x.gguf', size: 9, state: 'ready', reason: null },
    ], partials: [] }
    const html = drawn()
    const aside = html.slice(html.indexOf('class="studio-models-aside"'))
    expect(aside).toContain('<section class="studio-model-kind" aria-label="Files"><h4 class="studio-model-kind-title">Files</h4>')
    expect(rows(aside, 'Files of Qwen3 4B').map(r => r.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()))
      .toEqual(['q.gguf 3.00 GB Delete', 'README.md 7 B Delete'])
  })

  it('has no Files in the detail until the files are read', () => {
    expect(drawn()).not.toContain('aria-label="Files"')
  })

  it('says at the foot of Installed which files no model can use, and why, with Delete; a partial waits for the catalogue (modelFiles.test)', () => {
    filesRead.listing = { onServer: false, files: [{ repo: 'o/broken', file: 'b.gguf', size: 10, state: 'unreadable', reason: 'its GGUF header can\'t be read' }],
      partials: [{ repo: 'o/p', file: 'p.gguf', etag: 'e', bytesSoFar: 5, size: 10, downloading: false, resume: 'o/p:p.gguf' }] }
    const html = drawn()
    const installed = bodies(html)[0] ?? ''
    expect(installed).toContain('Can&#x27;t be used')
    const listed = rows(installed, 'Files no model can use').map(r => r.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim())
    expect(listed).toEqual(['b.gguf o/broken its GGUF header can&#x27;t be read 10 B Delete'])
  })
})

describe('the tabs\' badges', () => {
  const badges = (t: ReturnType<typeof modelsTabs>) => t.map(x => `${x.label}${x.badge == null ? '' : `: ${renderToStaticMarkup(createElement('span', null, x.badge))}`}`)
  const base = { server: false, view: 'installed' as const, searching: false, installedMatches: 3, getMatches: 5, downloading: 0 }

  it('say nothing with no search and nothing downloading', () => {
    expect(badges(modelsTabs(base))).toEqual(['Installed', 'Get models'])
  })

  it('count a search\'s matches on the tab not chosen, said as matches', () => {
    expect(badges(modelsTabs({ ...base, searching: true }))).toEqual(['Installed', 'Get models: <span>5<span class="studio-sr"> matches</span></span>'])
    expect(badges(modelsTabs({ ...base, searching: true, view: 'get', installedMatches: 1 })))
      .toEqual(['Installed: <span>1<span class="studio-sr"> match</span></span>', 'Get models'])
    expect(badges(modelsTabs({ ...base, searching: true, getMatches: null })), 'until the catalogue is read').toEqual(['Installed', 'Get models'])
  })

  it('count the downloads under way on Get models, with a pulsing amber light', () => {
    const [, get] = badges(modelsTabs({ ...base, downloading: 2 }))
    expect(get).toBe('Get models: <span><span class="desk-led studio-led-pulse" data-color="amber" aria-hidden="true"></span>2<span class="studio-sr"> downloading</span></span>')
    expect(badges(modelsTabs({ ...base, downloading: 2, view: 'get' }))[1], 'on the chosen tab too').toContain('downloading')
  })

  it('name the first tab "On server" with a server', () => {
    expect(modelsTabs({ ...base, server: true })[0]?.label).toBe('On server')
  })

  it('open on Get models only when the status is read with nothing in it, and Get models is on', () => {
    expect(defaultView([], true)).toBe('get')
    expect(defaultView([], false)).toBe('installed')
    expect(defaultView(null, true)).toBe('installed')
    expect(defaultView([{}], true)).toBe('installed')
  })

  it('count as installed this computer\'s models with every file there, and a server\'s it has or is getting', () => {
    const ready = { available: true, loaded: false, loading: false }
    const missing = { available: false, loaded: false, loading: false }
    const getting = { available: false, loaded: false, loading: false, download: { state: 'downloading' } }
    expect(installedOf([ready, missing, getting], false)).toEqual([ready])
    expect(installedOf([ready, missing, getting], true)).toEqual([ready, getting])
  })

  it('keep a model loaded or loading whose files went, so it can still be unloaded', () => {
    const loaded = { available: false, loaded: true, loading: false }
    const loading = { available: false, loaded: false, loading: true }
    expect(installedOf([loaded, loading], false)).toEqual([loaded, loading])
    expect(installedOf([loaded, loading], true)).toEqual([loaded, loading])
  })
})

describe('a downloading light', () => {
  it('pulses gently, and holds still under reduced motion', () => {
    const css = readFileSync(path.join(import.meta.dirname, 'studio.css'), 'utf8')
    expect(css).toMatch(/\.studio-led-pulse \{ animation: studio-led-pulse [^}]*infinite; \}/)
    expect(css).toContain('@media (prefers-reduced-motion: reduce) { .studio-led-pulse { animation: none; } }')
  })
})

describe('only the lists scroll (#206)', () => {
  it('keeps the kinds, the search and "Add any model…" above the scrolling lists, and the detail beside them', () => {
    given(status(model('chat:a', 'Alpha')))
    const html = renderToStaticMarkup(createElement(ModelLists, { query: '', onQuery: () => {}, getModels: { on: localDownloads } }))
    const scroll = html.indexOf('class="studio-models-scroll"')
    const aside = html.indexOf('class="studio-models-aside"')
    expect(scroll).toBeGreaterThan(-1)
    expect(html.slice(0, scroll)).toContain('Search models')
    expect(html.slice(0, scroll)).toContain('Add any model…')
    expect(html.slice(scroll, aside)).toContain('Models in the cache')
    expect(html.slice(aside)).toContain('Alpha')
    expect(html).toContain('role="region" aria-label="Installed models" tabindex="0"')
    expect(html, 'Get models scrolls in a region of its own').toContain('role="region" aria-label="Models to get" tabindex="0"')
  })
  it('gives the lists the whole width when there is no detail to show', () => {
    given(status())
    const html = draw('')
    expect(html).toContain('studio-models-body studio-models-body-alone')
    expect(html).not.toContain('studio-models-aside')
  })
})

describe('with a server, the server\'s models', () => {
  const SERVER = 'https://fornax.example:8443'
  const onServer = (...models: Model[]) => ({ ...status(...models), cacheRoot: null, server: SERVER }) as unknown as Status
  const served = (id: string, name: string, extra: Partial<Model> = {}) => model(id, name, { parts: [], sizeBytes: -1, ...extra })

  it('lists them where the cache was, saying where they are once, not on every row, and not this computer\'s cache', () => {
    given(onServer(served('chat:qwen3-0.6b', 'Qwen3 0.6B'), served('chat:acme/x-GGUF:Q4_K_M', 'acme/x-GGUF:Q4_K_M', { loaded: true })))
    const html = draw('')
    // said once, in the footer off a desk; no heading over the list (fornax-studio#236)
    expect(html).not.toContain(`>On ${SERVER}<`)
    expect(html).not.toContain('In the cache')
    const shown = rows(html, `Models on ${SERVER}`)
    expect(shown).toHaveLength(2)
    for (const row of shown) expect(row).not.toContain(SERVER)
    expect(shown[0]).toContain('aria-label="Not loaded"')
    expect(shown[0]).toContain('—')
    expect(shown[1]).toContain('aria-label="Loaded"')
    expect(html).not.toContain('Runs on')
    expect(html).toContain(`Models on ${SERVER}</p>`)
    expect(html).not.toContain('Hugging Face cache')
    // no actions until the placement says the server takes them (an older backend refused them)
    expect(html).not.toMatch(/<button[^>]*>(Load|Unload)<\/button>/)
  })

  it('names the server once, in the window\'s title bar, as host and port, and not again in the footer (fornax-studio#236)', () => {
    given(onServer(served('chat:qwen3-0.6b', 'Qwen3 0.6B')))
    windowNote.inWindow = true
    try {
      const html = draw('')
      expect(windowNote.note).toBe('fornax.example:8443')
      // only the list's name for assistive technology says it, which the title bar doesn't reach
      expect(html.replaceAll(`aria-label="Models on ${SERVER}"`, '')).not.toContain(SERVER)
      expect(html).not.toContain('studio-footnote')
    } finally {
      windowNote.inWindow = false
    }
  })

  it('puts nothing in the title bar for this computer\'s cache, whose footer still says where it is', () => {
    windowNote.inWindow = true
    try {
      const html = draw('')
      expect(html).toContain('Hugging Face cache:')
      // the cache's list keeps its heading: only a server's address moves to the title bar
      expect(html).toContain('>In the cache<')
      expect(windowNote.note).toBeNull()
    } finally {
      windowNote.inWindow = false
    }
  })

  it('isn\'t this computer\'s cache when the server set can\'t be used, though it has no address to show', () => {
    given({ ...onServer(), server: null, problem: 'the server set in Settings is not a URL' } as unknown as Status)
    const html = draw('')
    expect(html).not.toContain('In the cache')
    expect(html).toContain('Models on the server</p>')
    expect(windowNote.note).toBeNull()
    expect(html).toContain('The server serves no model Studio runs yet.')
    expect(html).toContain('Studio couldn&#x27;t list the server&#x27;s models: the server set in Settings is not a URL')
  })

  it('says a download under way, with its progress, and one that failed, in the server\'s words', () => {
    const down = served('chat:acme/down-GGUF:Q4_K_M', 'down', { available: false, download: { state: 'downloading', progress: { fraction: 0.25, phase: 'DOWNLOADING', setBytesDone: 250, setBytesTotal: 1000, bytesPerSecond: 0, etaSeconds: null } as never } })
    const fail = served('chat:acme/fail-GGUF:Q4_K_M', 'fail', { available: false, download: { state: 'failed', code: 'hub_access_denied', message: 'the server\'s token can\'t read it' } })
    given(onServer(down, fail))
    const [downRow, failRow] = rows(draw(''), `Models on ${SERVER}`)
    expect(downRow).toContain('aria-label="Downloading 25%"')
    expect(failRow).toContain('aria-label="Download failed"')
    // the detail of each says the rest
    expect(draw('')).toContain('250\u00a0B of 1000\u00a0B')
    given(onServer(fail))
    expect(draw('')).toContain(`Its download on ${SERVER} failed: the server&#x27;s token can&#x27;t read it`)
  })

  it('finds a model added by you under the kind its lookup said: ready, or failed (fornax-studio#139)', () => {
    const embed = (ref: string): AddedModel => ({
      ref, license: 'apache-2.0', licenseLink: null, cardUrl: `https://huggingface.co/${ref.split(':')[0]}`, files: ['embed-Q8_0.gguf'],
      server: SERVER, added: '2026-12-07T10:00:00.000Z', kind: 'embedding',
    })
    const store = new Map([[ADDED_KEY, JSON.stringify([embed('acme/ready-GGUF:Q8_0'), embed('acme/fail-GGUF:Q8_0')])]])
    vi.stubGlobal('window', { localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: () => {} } })
    given(onServer(
      served('embedding:acme/ready-GGUF:Q8_0', 'ready', { kind: 'embedding' }),
      served('embedding:acme/fail-GGUF:Q8_0', 'fail', { kind: 'embedding', available: false, download: { state: 'failed', code: 'insufficient_disk', message: 'no room' } }),
    ))
    const html = renderToStaticMarkup(createElement(ModelLists, { query: '', onQuery: () => {}, getModels: { on: serverDownloads(SERVER) } }))
    vi.unstubAllGlobals()
    const [ready, fail] = rows(html, 'Models added by you')
    expect(ready).toContain('On the server')
    expect(fail).toContain('Failed')
    expect(fail).toContain('no room')
  })

  it('follows where models run while the window is open, and puts none of the server\'s failures on this computer\'s rows (fornax-studio#93)', () => {
    const failed = served('chat:acme/fail-GGUF:Q4_K_M', 'fail', { available: false, download: { state: 'failed', code: 'insufficient_disk', message: 'no room' } })
    const ready = served('chat:acme/ready-GGUF:Q4_K_M', 'ready')
    given(onServer(failed, ready))
    // the placement is read again as the polled status moves to another place
    renderToStaticMarkup(createElement(ModelLists, { query: '', onQuery: () => {}, getModels: { on: localDownloads } }))
    expect(following.current).toBe(SERVER)
    // and again on each change of the desktop app's server choice (fornax-studio#359), as on Refresh
    choice.current = { seq: 4 }
    renderToStaticMarkup(createElement(ModelLists, { query: '', onQuery: () => {}, getModels: { on: localDownloads } }))
    const before = again.current as number
    choice.current = { seq: 5 }
    renderToStaticMarkup(createElement(ModelLists, { query: '', onQuery: () => {}, getModels: { on: localDownloads } }))
    expect(again.current).toBe(before + 1)
    choice.current = null
    // the status is the server's, Get models still this computer's: none of the server's is said of a local row
    expect(getModels.current?.failedOnServer?.('acme/fail-GGUF:Q4_K_M', null)).toBeNull()
    expect(getModels.current?.onServer?.('acme/ready-GGUF:Q4_K_M', null)).toBe(false)
    // once both are the server's, they are
    renderToStaticMarkup(createElement(ModelLists, { query: '', onQuery: () => {}, getModels: { on: serverDownloads(SERVER) } }))
    expect(getModels.current?.failedOnServer?.('acme/fail-GGUF:Q4_K_M', null)).toMatchObject({ message: expect.stringContaining('no room') })
    expect(getModels.current?.onServer?.('acme/ready-GGUF:Q4_K_M', null)).toBe(true)
  })

  it('says why it listed nothing when the server couldn\'t be asked', () => {
    given({ ...onServer(), problem: `can't reach the server (${SERVER})` } as Status)
    const html = draw('')
    expect(html).toContain(`Studio couldn&#x27;t list the server&#x27;s models: can&#x27;t reach the server (${SERVER})`)
    expect(html).toContain(`${SERVER} serves no model Studio runs yet.`)
  })
})

describe('a context size, for a model that takes one (#103)', () => {
  const SERVER = 'https://fornax.example:8443'
  const THERE: ModelActions = { load: true, pin: true, note: null }
  const sizedModel = (extra: Partial<Model> = {}) =>
    model('chat:qwen3-0.6b', 'Qwen3 0.6B', { parts: [], takesContext: true, contextLength: 8192, maxContextLength: 40960, ...extra })
  it('opens the size picker for the model the detail asks it for (ModelDetail.test presses the detail)', () => {
    given({ ...status(sizedModel()), cacheRoot: null, server: SERVER } as unknown as Status)
    expect(renderToStaticMarkup(createElement(ModelLists, { query: '', onQuery: () => {}, actions: THERE, getModels: null })))
      .toMatch(/<button[^>]*>Load…<\/button>/)
    const opened = vi.fn(), load = vi.fn(async () => {}), unload = vi.fn(async () => {}), pin = vi.fn(async () => {})
    const asked = vi.fn(), anatomy = vi.fn()
    const act = detailActions({ load, unload, pin }, opened, asked, anatomy)
    act.size('chat:qwen3-0.6b', 'load')
    expect(opened).toHaveBeenCalledWith({ id: 'chat:qwen3-0.6b', action: 'load' })
    act.size('chat:qwen3-0.6b', 'pin')
    expect(opened).toHaveBeenCalledWith({ id: 'chat:qwen3-0.6b', action: 'pin' })
    act.load('a')
    act.unload('b')
    act.pin('c', false)
    expect([load.mock.calls, unload.mock.calls, pin.mock.calls]).toEqual([[['a']], [['b']], [['c', false]]])
    act.ask('d', 'unpin')
    expect(asked).toHaveBeenCalledWith({ id: 'd', what: 'unpin' })
    act.anatomy('e', 'E')
    expect(anatomy).toHaveBeenCalledWith('e', 'E')
  })

  it('loads or pins with the size chosen', async () => {
    const load = vi.fn(async () => {}), pin = vi.fn(async () => {})
    await sized('load', 'chat:qwen3-0.6b', 32768, { load, pin })
    expect(load).toHaveBeenCalledWith('chat:qwen3-0.6b', 32768)
    await sized('pin', 'chat:qwen3-0.6b', 40960, { load, pin })
    expect(pin).toHaveBeenCalledWith('chat:qwen3-0.6b', true, 40960)
  })

  it('closes the picker once the model is loaded or loading elsewhere, stops offering a size, or is gone, and draws it with the model as listed now', () => {
    expect(stillSizing('chat:qwen3-0.6b', [sizedModel({ contextLength: 16384 })])?.contextLength).toBe(16384)
    expect(stillSizing('chat:qwen3-0.6b', [sizedModel({ loaded: true })])).toBeNull()
    expect(stillSizing('chat:qwen3-0.6b', [sizedModel({ loading: true })])).toBeNull()
    expect(stillSizing('chat:qwen3-0.6b', [sizedModel({ takesContext: false })])).toBeNull()
    expect(stillSizing('chat:qwen3-0.6b', [])).toBeNull()
    expect(stillSizing(null, [sizedModel()])).toBeNull()
  })

  it('says a loaded model\'s context of its window in the detail', () => {
    given({ ...status(sizedModel({ loaded: true, contextLength: 32768 })), cacheRoot: null, server: SERVER } as unknown as Status)
    expect(renderToStaticMarkup(createElement(ModelLists, { query: '', onQuery: () => {}, actions: THERE, getModels: null })))
      .toContain('Context 32K of 40K')
  })
})

describe('a larger context asked for from the chat', () => {
  const sizedModel = (extra: Partial<Model> = {}) => model('chat:qwen3', 'Qwen3', { takesContext: true, contextLength: 8192, maxContextLength: 40960, ...extra })
  it('waits while the model is still loaded or loading, then opens the picker', () => {
    expect(largerContextStep('chat:qwen3', [sizedModel({ loaded: true })], new Map())).toBe('wait')
    expect(largerContextStep('chat:qwen3', [sizedModel({ loading: true })], new Map())).toBe('wait')
    expect(largerContextStep('chat:qwen3', [sizedModel()], new Map())).toBe('open')
  })

  it('is dropped where the unload failed, or the model is gone or takes no size', () => {
    expect(largerContextStep('chat:qwen3', [sizedModel({ loaded: true })], new Map([['chat:qwen3', 'refused']]))).toBe('drop')
    expect(largerContextStep('chat:qwen3', [], new Map())).toBe('drop')
    expect(largerContextStep('chat:qwen3', [sizedModel({ takesContext: false })], new Map())).toBe('drop')
  })
})
