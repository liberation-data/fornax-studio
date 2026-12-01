'use client'

import { Button, Pane, PaneHeader, Section, Table } from '@liberation-data/desk/react'
import type { Column } from '@liberation-data/desk/react'
import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Model } from './api'
import { bytes } from './format'
import { gpuText, loadedModels, pool, unloadable } from './pool'
import { Meter, gpuMeters } from './meters'
import { useStudio } from './state'

/** The Memory window: what Fornax holds, the memory in use, and a way to let go of it. */
export function Memory() {
  const { status, problem, unload, pending } = useStudio()
  const loaded = loadedModels(status)
  const free = unloadable(status, pending)

  const columns = useMemo<Column<Model>[]>(() => [
    { key: 'name', header: 'Model', render: m => m.name },
    { key: 'state', header: 'State', width: '8rem', render: m => (m.inUse ? 'Working' : 'Idle') },
    { key: 'sizeBytes', header: 'Size', numeric: true, width: '6rem', render: m => bytes(m.sizeBytes) },
    {
      key: 'action', header: <span className="studio-sr">Action</span>, width: '6rem', align: 'end',
      render: m => <Button size="small" disabled={m.inUse || pending.has(m.id)} onClick={() => void unload(m.id)}>Unload</Button>,
    },
  ], [unload, pending])

  return (
    <Pane
      label="Memory"
      header={<PaneHeader title="Memory" actions={
        <Button size="small" intent="quiet" disabled={!free.length} onClick={() => free.forEach(m => void unload(m.id))}>Unload All</Button>
      } />}
    >
      <div className="studio-models">
        {problem && <p className="studio-failure">Fornax&apos;s backend is not answering: {problem}</p>}
        {status && (
          <Section title="In use">
            <div className="studio-meters">
              <Meter label="Loaded by Fornax (estimated from the weights)" used={status.loadedBytes} total={status.budgetBytes} />
              {gpuMeters(status.gpu)}
            </div>
            <p className="desk-text-small desk-text-muted">
              Fornax&apos;s pool keeps models loaded between uses within its budget, unloading the least recently used to make room, and any
              idle for a while. What a render needs while it runs isn&apos;t counted in the budget.
            </p>
          </Section>
        )}
        <Section title="Loaded models">
          <Table label="Loaded models" rows={loaded} columns={columns} rowId={m => m.id} empty={status ? 'Nothing loaded.' : 'Reading what is loaded…'} />
        </Section>
      </div>
    </Pane>
  )
}

/**
 * The applet in the desk's top right corner: what Fornax holds, the GPU's memory and the engine it runs on. It opens Memory. It is put
 * on the desk itself, under the windows, until Desk has a place for such things (desk#64).
 */
export function MemoryApplet({ open, engine }: { open: () => void; engine: string | null }) {
  const { status, problem } = useStudio()
  const [stage, setStage] = useState<Element | null>(null)
  useEffect(() => setStage(document.querySelector('.desk-stage')), [])
  if (!stage || (!status && !problem)) return null
  return createPortal(
    <button type="button" className="studio-applet" onClick={open} title="Open Memory">
      <AppletText engine={engine} />
    </button>,
    stage,
  )
}

export function AppletText({ engine }: { engine: string | null }) {
  const { status, problem } = useStudio()
  const held = pool(problem, loadedModels(status).length, status?.loadedBytes)
  const lines = problem ? [] : [gpuText(status?.gpu ?? []), engine].filter(line => line != null)
  return (
    <>
      <span className="studio-pool"><span className="studio-pool-dot" data-state={held.state} aria-hidden="true" />{held.text}</span>
      {lines.map(line => <span key={line} className="desk-text-caption desk-text-muted">{line}</span>)}
    </>
  )
}
