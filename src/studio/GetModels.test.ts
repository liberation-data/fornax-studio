import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { CatalogueSet } from './api'
import { catalogueColumns } from './catalogueColumns'
import { TOKEN_REFUSED, setStateOf } from './downloads'
import type { SetStage } from './downloads'
import { GetModels, discardsOf, offeredIds } from './GetModels'
import { localDownloads } from './modelDownloads'
import { fileRows } from './modelFiles'
import { SetDetail, SetFailureWords, SetKind } from './SetDetail'

/** The props Get models' catalogue table was last drawn with. */
const { chosenTable } = vi.hoisted(() => ({ chosenTable: { current: null as { selection?: string; onSelect?: unknown; label?: string } | null } }))
vi.mock('@liberation-data/desk/react', async original => {
  const desk = await original<typeof import('@liberation-data/desk/react')>()
  const { createElement: h } = await import('react')
  return { ...desk, Table: (props: Parameters<typeof desk.Table>[0]) => {
    if (props.label === 'Models Fornax4j knows by name') chosenTable.current = props as typeof chosenTable.current
    return h(desk.Table, props)
  } }
})

const TERMS = 'https://huggingface.co/acme/x'
const draw = (reason: string) => renderToStaticMarkup(createElement(SetFailureWords, { failure: { id: 'x', reason, message: `${reason} said`, termsUrl: TERMS } }))

describe('a set\'s failure in its row', () => {
  it('links the terms of a gated repo the Hub refused', () => {
    expect(draw('ACCESS_DENIED')).toContain(`href="${TERMS}"`)
  })
  it('links no terms beside a refused token, even when its failure carries a termsUrl', () => {
    const html = draw(TOKEN_REFUSED)
    expect(html).toContain(`${TOKEN_REFUSED} said`)
    expect(html).not.toContain(TERMS)
  })
})

describe('a set\'s kind in its row', () => {
  it('says a kind Studio has no window for is for the server\'s other apps (fornax-studio#147)', () => {
    const kind = (k: 'speech' | 'embedding' | 'rerank' | 'image') => renderToStaticMarkup(createElement(SetKind, { kind: k }))
    expect(kind('speech')).toBe('<div class="studio-model-name"><span>Speech</span><span class="desk-text-caption desk-text-muted">For its other apps</span></div>')
    // an embedding set (fornax-studio#105), offered only with a server: Worlds and other apps embed with it
    expect(kind('embedding')).toBe('<div class="studio-model-name"><span>Embedding</span><span class="desk-text-caption desk-text-muted">For its other apps</span></div>')
    // a reranker (fornax-studio#215), offered only with a server: apps rerank search results with it
    expect(kind('rerank')).toBe('<div class="studio-model-name"><span>Rerank</span><span class="desk-text-caption desk-text-muted">For its other apps</span></div>')
    expect(kind('image')).toBe('Image')
  })
})

describe('a set chosen in Get models (#213)', () => {
  const GB = 2 ** 30
  const gemma: CatalogueSet = {
    id: 'gemma4-e4b', aliases: [], kind: 'vision', title: 'Gemma 4 E4B', engine: 'llama.cpp', license: 'gemma: Gemma Terms of Use', gated: true,
    termsUrl: 'https://huggingface.co/acme/gemma', state: 'PARTIAL', bytesOnDisk: GB, downloading: false, progress: null, capabilities: ['chat', 'vision', 'tools'],
    parts: [
      { role: 'model', repo: 'acme/gemma', file: 'gemma.gguf', state: 'PARTIAL', bytesOnDisk: GB, size: 4 * GB },
      { role: 'mmproj', repo: 'acme/gemma', file: 'mmproj.gguf', state: 'MISSING', bytesOnDisk: 0, size: -1 },
    ],
  }
  const partialRow = fileRows({ onServer: false, files: [], partials: [{ repo: 'acme/gemma', file: 'gemma.gguf', etag: 'e', bytesSoFar: GB, size: 4 * GB, downloading: false, resume: 'gemma4-e4b' }] })
  const draw = (over: Partial<Parameters<typeof SetDetail>[0]> = {}) => renderToStaticMarkup(createElement(SetDetail, {
    set: gemma, shown: setStateOf(gemma, 'partial', null), progress: null, failure: null,
    plan: { plan: { id: gemma.id, complete: false, bytesToDownload: 3.5 * GB, bytesTotal: 4.5 * GB, freeBytes: 100 * GB, license: null, gated: true } },
    downloads: localDownloads, action: { label: 'Resume', run: () => {} }, partials: partialRow, onDiscard: () => {}, ...over,
  }))
  /** The words, a no-break space read as a space. */
  const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()

  it('is a region named by the set, saying its state, kind, engine, licence, terms and what it does', () => {
    const html = draw()
    expect(html).toMatch(/^<div class="studio-model-detail" aria-label="Gemma 4 E4B" role="region"><h3 class="studio-model-detail-title">Gemma 4 E4B<span class="studio-badge"[^>]*>gated<\/span><\/h3>/)
    expect(text(html), 'the mmproj\'s size not known yet').toContain('Partial, 1.00 GB so far')
    expect(text(html)).toContain('Kind Vision Engine llama.cpp Licence gemma Gated Accept its terms on Hugging Face first: its terms Does chat, vision, tools')
    expect(html).toContain('href="https://huggingface.co/acme/gemma"')
  })

  it('lists its files with their sizes, and what the download takes against the free disk', () => {
    const t = text(draw())
    expect(t).toContain('Files gemma.gguf acme/gemma 1.00 GB of 4.00 GB mmproj.gguf acme/gemma Size not known yet')
    expect(t).toContain('Download 3.50 GB to download, 100 GB free.')
    expect(text(draw({ plan: undefined }))).toContain('Download Asking…')
    expect(text(draw({ plan: { problem: 'the Hub is unreachable' } }))).toContain('Download Couldn&#x27;t ask: the Hub is unreachable')
  })

  it('offers the row\'s action, and Discard for its partial download here', () => {
    const html = draw()
    // the detail's one primary is its action, but Cancel, which with Discard is destructive (#262)
    expect(html).toMatch(/<button[^>]*data-intent="default"[^>]*>Resume<\/button>/)
    expect(html).toMatch(/<button[^>]*data-intent="destructive"[^>]*aria-label="Discard gemma.gguf"/)
    expect(draw({ action: { label: 'Cancel', run: () => {} } })).toMatch(/<button[^>]*data-intent="destructive"[^>]*>Cancel<\/button>/)
    expect(draw({ action: { label: 'Cancel', run: () => {} } })).not.toContain('data-intent="default"')
    expect(draw({ partials: [] })).not.toContain('Discard')
    expect(draw({ action: null, partials: [] })).not.toContain('<button')
  })

  it('offers no Discard while the set downloads, or without this computer\'s files', () => {
    const files = { rows: partialRow } as unknown as Parameters<typeof discardsOf>[2]
    expect(discardsOf(gemma, 'partial', files)).toEqual(partialRow)
    expect(discardsOf(gemma, 'downloading', files)).toEqual([])
    expect(discardsOf(gemma, 'partial', null)).toEqual([])
  })

  it('pulses its light only while it downloads', () => {
    expect(draw()).not.toContain('studio-led-pulse')
    expect(draw({ shown: setStateOf(gemma, 'downloading', null) })).toContain('studio-led-pulse')
  })

  it('reads its Hugging Face card and notes by its catalogue id', () => {
    expect(draw()).toContain('Reading what Studio keeps about it…')
  })

  it('says its failure, with the terms to accept', () => {
    expect(draw({ failure: { id: gemma.id, reason: 'ACCESS_DENIED', message: 'gated', termsUrl: TERMS } })).toContain(`href="${TERMS}"`)
  })
})

describe('Get models\' rows (#213)', () => {
  const x: CatalogueSet = {
    id: 'x', aliases: [], kind: 'chat', title: 'X', engine: 'llama.cpp', license: null, gated: false, termsUrl: null, state: 'MISSING',
    bytesOnDisk: 0, downloading: false, progress: null, parts: [{ role: 'model', repo: 'o/x', file: 'x.gguf', state: 'MISSING', bytesOnDisk: 0, size: -1 }],
  }
  const columns = (stage: SetStage, acted: string[] = []) => catalogueColumns({ stageOf: () => stage, progress: {}, failures: {}, pulling: new Set(), act: (s, a) => acted.push(`${a} ${s.id}`) })
  const cell = (stage: SetStage, key: string) => renderToStaticMarkup(createElement('div', null, columns(stage).find(c => c.key === key)?.render?.(x) as never))

  it('pulse the state\'s light only while the set downloads', () => {
    expect(cell('downloading', 'state')).toContain('studio-led-pulse')
    expect(cell('downloading', 'state')).toContain('Downloading…')
    expect(cell('rest', 'state')).not.toContain('studio-led-pulse')
  })

  it('do what the row offers with its button', () => {
    const acted: string[] = []
    const button = columns('failed', acted).find(c => c.key === 'action')?.render?.(x) as { props: { onClick: () => void; children: string } }
    expect(button.props.children).toBe('Retry')
    button.props.onClick()
    expect(acted).toEqual(['Retry x'])
  })

  it('fill Cancel in the danger colour, and leave the other actions to Desk\'s normal button (#262)', () => {
    const intent = (stage: SetStage) => (columns(stage).find(c => c.key === 'action')?.render?.(x) as { props: { intent?: string } }).props.intent
    expect(intent('downloading')).toBe('destructive')
    expect(intent('failed')).toBeUndefined()
  })

  it('can each be chosen, one at a time, the chosen one\'s detail beside the list', () => {
    const html = renderToStaticMarkup(createElement(GetModels, { onGot: () => {} }))
    expect(html).toContain('role="region" aria-label="Models to get" tabindex="0"')
    expect(chosenTable.current?.selection).toBe('single')
    expect(chosenTable.current?.onSelect).toBeTypeOf('function')
  })
})

describe('the sets Get models says it offers, for what can\'t be used (#213)', () => {
  const sets = [{ id: 'a' }, { id: 'b' }] as CatalogueSet[]

  it('are their ids once the catalogue is read', () => {
    expect(offeredIds(sets, null)).toEqual(new Set(['a', 'b']))
    expect(offeredIds([], null)).toEqual(new Set())
  })

  it('are not known until it is read, nor while it can\'t be, so no partial download is said to be of no use', () => {
    expect(offeredIds(null, null)).toBeNull()
    expect(offeredIds([], 'the backend is not answering')).toBeNull()
  })
})
