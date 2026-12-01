'use client'

import { Button, Led, Pane, PaneHeader, Section, Table } from '@liberation-data/desk/react'
import type { Column } from '@liberation-data/desk/react'
import { useMemo } from 'react'
import type { Model } from './api'
import { bytes, partsWords, seconds } from './format'
import { GetModels } from './GetModels'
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

/** The models Fornax can run from the Hugging Face cache, which are loaded, and the ones to get. Memory is a window of its own. */
export function Models() {
  const { status, problem, refresh, load, unload, pending } = useStudio()

  const columns = useMemo<Column<Model>[]>(() => [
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
      render: m => m.loaded
        ? <Button size="small" disabled={m.inUse || pending.has(m.id)} onClick={() => void unload(m.id)}>Unload</Button>
        : <Button size="small" disabled={!m.available || m.loading || pending.has(m.id)} onClick={() => void load(m.id)}>Load</Button>,
    },
  ], [load, unload, pending])

  return (
    <Pane
      label="Models"
      header={<PaneHeader title="Models" actions={<Button size="small" intent="quiet" onClick={refresh}>Refresh</Button>} />}
      footer={status && <p className="studio-footnote desk-text-caption desk-text-muted">Hugging Face cache: {status.cacheRoot}</p>}
    >
      <div className="studio-models">
        {problem && <p className="studio-failure">Fornax&apos;s backend is not answering: {problem}</p>}
        <GetModels onGot={refresh} />
        <Section title="In the cache">
          <Table
            label="Models in the cache"
            rows={status?.models ?? []}
            columns={columns}
            rowId={m => m.id}
            empty={status ? 'Nothing in the cache that Fornax can run yet. Get one above.' : 'Reading the cache…'}
          />
        </Section>
      </div>
    </Pane>
  )
}
