'use client'

import { Button, Pane, PaneHeader, Section, Table } from '@liberation-data/desk/react'
import type { Column, Widget } from '@liberation-data/desk/react'
import { useEffect, useMemo, useState } from 'react'
import type { Model } from './api'
import { bytes } from './format'
import { gpuText, heldPool, loadedModels, unloadable } from './pool'
import { Meter, gpuMeters } from './meters'
import { PinnedConfirm, stillAsking } from './PinnedConfirm'
import { SharedServerArea } from './SharedServer'
import { useStudio } from './state'

/** The Memory window: on the shared server, its Server area (Stop server); what Fornax holds, the memory in use, and a way to let go of it. */
export function Memory() {
  const { status, problem, unload, pending, failures } = useStudio()
  const loaded = loadedModels(status)
  const free = unloadable(status, pending)
  // A pinned model's Unload asks first (#97); the question goes if the model is no longer loaded or pinned.
  const [asking, setAsking] = useState<string | null>(null)
  const askingModel = stillAsking(asking === null ? null : { id: asking, what: 'unload' }, loaded)
  useEffect(() => {
    if (asking && !askingModel) setAsking(null)
  }, [asking, askingModel])

  const columns = useMemo<Column<Model>[]>(() => [
    {
      key: 'name', header: 'Model',
      render: m => (failures.has(m.id)
        ? <div className="studio-model-name"><span>{m.name}</span><span className="desk-text-caption studio-failure" role="alert">{failures.get(m.id)}</span></div>
        : m.name),
    },
    { key: 'state', header: 'State', width: '8rem', render: m => (m.inUse ? 'Working' : 'Idle') },
    { key: 'sizeBytes', header: 'Size', numeric: true, width: '6rem', render: m => bytes(m.sizeBytes) },
    {
      key: 'action', header: <span className="studio-sr">Action</span>, width: '6rem', align: 'end',
      render: m => (
        <Button size="small" intent="destructive" disabled={m.inUse || pending.has(m.id)} onClick={() => (m.pinned ? setAsking(m.id) : void unload(m.id))}>
          Unload
        </Button>
      ),
    },
  ], [unload, pending, failures])

  return (
    <Pane
      label="Memory"
      header={<PaneHeader title="Memory" actions={
        <Button size="small" intent="destructive" disabled={!free.length} onClick={() => free.forEach(m => void unload(m.id))}>Unload All</Button>
      } />}
    >
      <div className="studio-models">
        {problem && <p className="studio-failure">Fornax&apos;s backend is not answering: {problem}</p>}
        <SharedServerArea />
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
      {askingModel && (
        <PinnedConfirm what="unload" name={askingModel.name} onKeep={() => setAsking(null)}
          onGo={() => { setAsking(null); void unload(askingModel.id) }} />
      )}
    </Pane>
  )
}

/**
 * The desk's widget in its top right corner, behind the windows unless the person keeps it in front (the app menu's "Widgets in front"): what Fornax
 * holds, the GPU's memory and the engine it runs on. Choosing it opens Memory. There only once the backend has answered, or
 * failed to; it says so aloud when the backend stops answering, and nothing else. With no `open` (hosted, where there is no
 * Memory window) it only shows.
 */
export function useMemoryWidget(open: (() => void) | null, engine: string | null): Widget | null {
  const { status, problem } = useStudio()
  // The content reads the status itself: a new widget only when it comes or goes, the backend goes down or comes back, or the engine is known.
  const shown = Boolean(status || problem)
  const down = Boolean(problem)
  return useMemo(() => (!shown ? null : {
    id: 'status',
    label: 'Status',
    content: <span className="studio-widget-lines"><WidgetText engine={engine} /></span>,
    ...(open ? { onSelect: open } : {}),
    ...(down ? { announce: 'Fornax backend not answering' } : {}),
  }), [shown, down, engine, open])
}

/** The widget's lines, read from the studio's status at each render: what is held (with a server, "On the server" under it), then the GPU's memory and the engine, or only that the backend is down. */
export function WidgetText({ engine }: { engine: string | null }) {
  const { status, problem } = useStudio()
  const held = heldPool(problem, status)
  const lines = problem ? [] : [gpuText(status?.gpu ?? []), engine].filter(line => line != null)
  return (
    <>
      <span className="studio-pool" title={held.detail}><span className="studio-pool-dot" data-state={held.state} aria-hidden="true" />{held.text}</span>
      {held.where && <span className="desk-text-caption desk-text-muted">{held.where}</span>}
      {lines.map(line => <span key={line} className="desk-text-caption desk-text-muted">{line}</span>)}
    </>
  )
}
