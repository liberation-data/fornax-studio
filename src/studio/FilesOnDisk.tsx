'use client'

import { Alert, Button, Section, Table } from '@liberation-data/desk/react'
import type { Column } from '@liberation-data/desk/react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { deleteModelFile, loadModelFiles } from './api'
import type { ModelFilesListing, PullFailure, PullProgress } from './api'
import { latest } from './downloads'
import { localDownloads } from './modelDownloads'
import type { ModelDownloads } from './modelDownloads'
import { deleteAsk, deleteTarget, fileRows, fileSizeWords, freedWords, rowActions, statusWords } from './modelFiles'
import type { FileRow } from './modelFiles'

/**
 * The model files on this computer (#203), on the Models window's Files tab: each with its size and status, Resume for
 * a download that stopped part way, and Delete, which asks first. Only this computer's cache: with a server, its models
 * are on its disk, and the window has no Files tab. A backend older than the files view (fornax4j#749) lists nothing,
 * and this says nothing.
 *
 * `asked` reads the files again when it changes (the window's Refresh); `onChanged` is told after a delete or a resumed
 * download ends, so the models listed follow.
 */
export function FilesOnDisk({ asked = 0, onChanged, downloads = localDownloads, load = loadModelFiles, remove = deleteModelFile }: {
  asked?: number
  onChanged: () => void
  /** Where a resumed download goes: this computer's cache, or a test's. */
  downloads?: ModelDownloads
  load?: typeof loadModelFiles
  remove?: typeof deleteModelFile
}): ReactElement | null {
  const [listing, setListing] = useState<ModelFilesListing | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [said, say] = useState<string | null>(null)
  /** The row a delete is asking about, by its key: the question goes if a read meanwhile no longer lists it as deletable. */
  const [asking, setAsking] = useState<string | null>(null)
  /** Resumed downloads this window watches, by the id they resume with, and what has arrived of each. */
  const [resuming, setResuming] = useState<Readonly<Record<string, PullProgress | null>>>({})
  const watching = useRef(new Map<string, AbortController>())

  // Only the latest read is taken: one asked before a Refresh or a delete, answering after it, would list files since gone.
  const reads = useMemo(latest, [])
  const read = useCallback(() => {
    reads(load(), l => { setListing(l); setProblem(null) }, (e: unknown) => setProblem(e instanceof Error ? e.message : String(e)))
  }, [load, reads])
  useEffect(read, [read, asked])
  // Leaving stops watching, not downloading: the backend's download goes on, and is listed as downloading.
  useEffect(() => () => { for (const a of watching.current.values()) a.abort() }, [])

  const resume = useCallback((id: string) => {
    if (watching.current.has(id)) return
    const abort = new AbortController()
    watching.current.set(id, abort)
    setResuming(r => ({ ...r, [id]: null }))
    say(null)
    downloads.start(id, e => {
      if (e.event === 'progress') setResuming(r => ({ ...r, [id]: e.data as PullProgress }))
      else if (e.event === 'error') say(`Couldn't resume ${id}: ${(e.data as PullFailure).message}`)
    }, abort.signal)
      .catch((err: unknown) => { if (!abort.signal.aborted) say(`Couldn't resume ${id}: ${err instanceof Error ? err.message : String(err)}`) })
      .finally(() => {
        watching.current.delete(id)
        setResuming(r => {
          const { [id]: _, ...rest } = r
          return rest
        })
        if (!abort.signal.aborted) { read(); onChanged() }
      })
  }, [downloads, read, onChanged])

  const del = useCallback((row: FileRow) => {
    setAsking(null)
    remove(deleteTarget(row)).then(r => say(freedWords(row, r.bytesFreed)), (e: unknown) => say(`Couldn't delete ${row.file}: ${e instanceof Error ? e.message : String(e)}`))
      .finally(() => { read(); onChanged() })
  }, [remove, read, onChanged])

  const rows = useMemo(() => fileRows(listing), [listing])
  const columns = useMemo((): Column<FileRow>[] => [
    {
      key: 'file', header: 'File',
      render: r => <span title={r.reason ?? undefined}>{r.file} <span className="desk-text-muted">{r.repo}</span></span>,
    },
    { key: 'status', header: 'Status', width: '8rem', render: r => <span className={r.status === 'ready' ? undefined : 'desk-text-muted'}>{progressWords(r, resuming) ?? statusWords(r)}</span> },
    { key: 'size', header: 'Size', numeric: true, width: '10rem', render: fileSizeWords },
    {
      key: 'actions', header: <span className="studio-sr">Actions</span>, width: '10rem',
      render: r => {
        const can = rowActions(r)
        const busy = r.partial !== null && r.partial.resume in resuming
        return (
          <span className="studio-file-actions">
            {can.resume && <Button size="small" disabled={busy} onClick={() => { if (r.partial) resume(r.partial.resume) }}>Resume</Button>}
            {can.delete && <Button size="small" intent="quiet" disabled={busy} onClick={() => setAsking(r.key)}>Delete</Button>}
          </span>
        )
      },
    },
  ], [resuming, resume])

  if (listing === null && problem === null) return null
  if (listing?.onServer) return null
  const askingRow = rows.find(r => r.key === asking && rowActions(r).delete) ?? null
  const ask = askingRow && deleteAsk(askingRow)
  return (
    <Section title="Files on disk">
      {problem && <p className="studio-failure" role="alert">Studio couldn&apos;t list the model files: {problem}</p>}
      {said && <p className="desk-text-small" role="status">{said}</p>}
      {listing && <Table label="Model files on disk" rows={rows} columns={columns} rowId={r => r.key} empty="No model files on disk." />}
      {askingRow && ask && (
        <Alert open destructive title={ask.title} message={ask.message} confirmLabel={ask.confirmLabel} cancelLabel={ask.cancelLabel}
          onCancel={() => setAsking(null)} onConfirm={() => del(askingRow)} />
      )}
    </Section>
  )
}

/** A resumed download's progress as its row says it, or null for a row not resuming here. */
export function progressWords(row: FileRow, resuming: Readonly<Record<string, PullProgress | null>>): string | null {
  if (row.partial === null || !(row.partial.resume in resuming)) return null
  const p = resuming[row.partial.resume]
  return p && p.fraction >= 0 ? `${Math.floor(p.fraction * 100)}%` : 'resuming…'
}

