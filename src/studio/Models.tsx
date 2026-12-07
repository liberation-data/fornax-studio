'use client'

import { Button, Led, Pane, PaneHeader, Section, Table, TextField } from '@liberation-data/desk/react'
import type { Column } from '@liberation-data/desk/react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { loadPlacement } from './api'
import type { Model, Placement } from './api'
import { bytes, partsWords, seconds } from './format'
import { GetModels } from './GetModels'
import { isHosted } from './hosted'
import { getModelsIn, localDownloads } from './modelDownloads'
import type { GetModelsMode } from './modelDownloads'
import { cachedSearchable, clearOnEscape, emptyWords, matching, noneMatch, resultWords, searchWords, settling } from './modelSearch'
import { licenseName } from './parts'
import { useStudio } from './state'

const KIND = { chat: 'Chat', image: 'Image', song: 'Song', video: 'Video', vision: 'Vision', transcription: 'Transcription' } as const

function state(m: Model, pending: boolean): { color: 'green' | 'amber' | 'off' | 'red'; words: string } {
  if (!m.available) return { color: 'red', words: 'Missing files' }
  if (m.loading || (pending && !m.loaded)) return { color: 'amber', words: 'Loading…' }
  if (m.inUse) return { color: 'green', words: 'Working' }
  if (m.loaded) return { color: 'green', words: m.stub ? 'Loaded (stub)' : 'Loaded' }
  return { color: 'off', words: 'In the cache' }
}

/**
 * The models Fornax can run from the Hugging Face cache, which are loaded, and the ones to get. Memory is a window of its own.
 * One search filters both lists; it lasts while the window is open and is not kept.
 *
 * Hosted, the list is the host's server's and read-only: no loading or unloading, which could pull a model out from under
 * another app using that server. Getting models is where models run (getModelsIn): with a server, to its disk when it
 * downloads on request, hosted too; else a line says who manages them.
 */
export interface ModelsProps {
  /** No loading or unloading at all, nor getting models but to a server that downloads on request: hosted, by default. */
  readonly readOnly?: boolean
  /** Why one model can't be loaded or unloaded here (a server that manages its own, a computer's models with FORNAX_LOCAL off), or null when it can. */
  readonly rowDisabled?: (model: Model) => string | null
}

const noReason = (): null => null

export function Models({ readOnly = isHosted(), rowDisabled = noReason }: ModelsProps) {
  const [query, setQuery] = useState('')
  return <ModelLists query={query} onQuery={setQuery} readOnly={readOnly} rowDisabled={rowDisabled} />
}

/** The Models window with its search as given: `onQuery` is told what is typed, and '' to clear it. */
export function ModelLists({ query, onQuery, readOnly = false, rowDisabled = noReason, getModels }: {
  query: string
  onQuery: (query: string) => void
  /** Get models as given (a test's), else as the backend's placement says. */
  getModels?: GetModelsMode | null
} & ModelsProps) {
  const { status, problem, refresh, load, unload, pending } = useStudio()
  const placed = useGetModels(readOnly)
  const mode = getModels === undefined ? placed : getModels
  // With Get models off, or not known yet, there is nothing to get, so none of the matches can be.
  const [gettable, setOfferedCount] = useState<number | null>(null)
  const getting = mode != null && 'on' in mode
  const offeredCount = getting ? gettable : 0
  const searching = searchWords(query).length > 0
  const cached = useMemo(() => matching(status?.models ?? [], query, cachedSearchable), [status, query])
  const cachedCount = status ? cached.length : null
  // A model added by reference is in the cache when Chat's model for its first file is (the backend's chat:repo/path).
  const inCache = useMemo(() => {
    const ids = new Set(status?.models.map(m => m.id))
    return (repo: string, path: string) => ids.has(`chat:${repo}/${path}`)
  }, [status])
  const nothing = searching && offeredCount === 0 && cachedCount === 0
  const announced = useSettled(resultWords(query, offeredCount, cachedCount))
  // Clearing by the button removes the button, so focus goes back to the field rather than to nowhere.
  const input = useRef<HTMLInputElement>(null)
  const clear = () => {
    onQuery('')
    input.current?.focus()
  }

  const columns = useMemo(() => {
    const all: Column<Model>[] = [
    {
      key: 'state', header: 'State', width: '8rem',
      render: m => {
        const s = state(m, pending.has(m.id))
        return <span className="studio-state"><Led color={s.color} />{s.words}</span>
      },
    },
    {
      key: 'name', header: 'Model', width: '45%',
      render: m => (
        <div className="studio-model-name">
          <span>{m.name}{m.stub && <span className="studio-badge">stub</span>}{m.license && <span className="studio-badge" title={m.license}>{licenseName(m.license)}</span>}</span>
          <span className="desk-text-caption desk-text-muted">
            {m.available
              ? partsWords(m.parts)
              : `Missing: ${m.parts.filter(p => !p.present).map(p => `${p.repo} ${p.file}`).join('; ')}`}
          </span>
        </div>
      ),
    },
    {
      key: 'engine', header: 'Engine', width: '8.5rem',
      render: m => (
        <div className="studio-model-name">
          <span>{m.engine}</span>
          <span className="desk-text-caption desk-text-muted">{KIND[m.kind]}</span>
        </div>
      ),
    },
    { key: 'sizeBytes', header: 'Size', numeric: true, width: '5.5rem', render: m => bytes(m.sizeBytes) },
    { key: 'loadSeconds', header: 'Load', numeric: true, width: '5rem', render: m => (m.loadSeconds == null ? '—' : seconds(m.loadSeconds)) },
    {
      key: 'action', header: <span className="studio-sr">Action</span>, width: '6rem', align: 'end',
      render: m => {
        const reason = rowDisabled(m)
        const button = m.loaded
          ? <Button size="small" disabled={reason !== null || m.inUse || pending.has(m.id)} onClick={() => void unload(m.id)}>Unload</Button>
          : <Button size="small" disabled={reason !== null || !m.available || m.loading || pending.has(m.id)} onClick={() => void load(m.id)}>Load</Button>
        return reason === null ? button : <span title={reason}>{button}</span>
      },
    },
    ]
    return readOnly ? all.filter(column => column.key !== 'action') : all
  }, [load, unload, pending, readOnly, rowDisabled])

  return (
    <Pane
      label="Models"
      header={<PaneHeader title="Models" actions={<Button size="small" intent="quiet" onClick={refresh}>Refresh</Button>} />}
      footer={status && <p className="studio-footnote desk-text-caption desk-text-muted">Hugging Face cache: {status.cacheRoot}</p>}
    >
      <div className="studio-models">
        {problem && <p className="studio-failure">Fornax&apos;s backend is not answering: {problem}</p>}
        <div className="studio-models-search">
          <TextField
            ref={input}
            label="Search models"
            labelHidden
            type="search"
            placeholder="Name, engine, kind, repo or licence"
            autoComplete="off"
            spellCheck={false}
            value={query}
            onChange={e => onQuery(e.target.value)}
            onKeyDown={e => clearOnEscape(e, query, clear)}
          />
          <p className="studio-sr" role="status">{announced}</p>
          {nothing && <NoMatches query={query} onClear={clear} />}
        </div>
        {mode && ('on' in mode
          ? <GetModels onGot={refresh} query={query} onMatches={setOfferedCount} downloads={mode.on} inCache={inCache} />
          : mode.off && <p className="studio-get-off desk-text-small desk-text-muted">{mode.off}</p>)}
        <Section title="In the cache">
          <Table
            label="Models in the cache"
            rows={cached}
            columns={columns}
            rowId={m => m.id}
            empty={emptyWords(status?.models.length ?? 0, status ? !getting ? 'Nothing in the cache that Fornax can run yet.' : 'Nothing in the cache that Fornax can run yet. Get one above.' : 'Reading the cache…')}
          />
        </Section>
      </div>
    </Pane>
  )
}

/**
 * Get models as the backend's placement says, read once as the window opens. Until it answers, it is as it was before
 * placements (here, this computer's; hosted, nothing yet); one that can't be read (an older backend) leaves it so.
 */
function useGetModels(hosted: boolean): GetModelsMode | null {
  const [placement, setPlacement] = useState<Placement | null | undefined>(undefined)
  useEffect(() => {
    let live = true
    loadPlacement().then(p => live && setPlacement(p), () => live && setPlacement(null))
    return () => { live = false }
  }, [])
  return useMemo(() => (placement === undefined ? (hosted ? null : { on: localDownloads }) : getModelsIn(placement, hosted)), [placement, hosted])
}

/** `words` once they have stood for half a second: what the live region says, so it isn't read out on every key. */
function useSettled(words: string): string {
  const [settled, setSettled] = useState(words)
  const settle = useMemo(() => settling(500, setSettled), [])
  useEffect(() => settle(words), [settle, words])
  useEffect(() => settle.cancel, [settle])
  return settled
}

/** Said when the search leaves no model in either list, with a way out. */
export function NoMatches({ query, onClear }: { query: string; onClear: () => void }) {
  return (
    <p className="studio-models-none">
      {noneMatch(query)} <Button size="small" intent="quiet" onClick={onClear}>Clear the search</Button>
    </p>
  )
}
