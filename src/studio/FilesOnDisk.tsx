'use client'

import { Alert, Button, Table } from '@liberation-data/desk/react'
import type { Column } from '@liberation-data/desk/react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { deleteModelFile, loadModelFiles } from './api'
import type { ModelFilesListing, PullFailure, PullProgress } from './api'
import { latest } from './downloads'
import { localDownloads } from './modelDownloads'
import type { ModelDownloads } from './modelDownloads'
import { deleteAsk, deleteTarget, fileRows, fileSizeWords, freedWords, rowActions, statusWords, unusableWhy } from './modelFiles'
import type { FileRow } from './modelFiles'

/**
 * The model files on this computer (#203, #213), as the Models window uses them: an installed model's files in its detail,
 * the files no model can use at the foot of the Installed tab, and a catalogue set's partial download in Get models. One
 * read for all three, with Resume for a download that stopped part way, and Delete, which asks first. Only this
 * computer's cache: with a server, its models are on its disk, and nothing is listed. A backend older than the files
 * view (fornax4j#749) lists nothing.
 */
export interface ModelFiles {
  /** Whether the files have been listed: until then (and from a backend older than the view) none are drawn. */
  readonly read: boolean
  readonly rows: readonly FileRow[]
  readonly problem: string | null
  /** What the last delete or resume said. */
  readonly said: string | null
  /** Resumed downloads watched here, by the id they resume with, and what has arrived of each. */
  readonly resuming: Readonly<Record<string, PullProgress | null>>
  readonly resume: (id: string) => void
  /** Asks before deleting the row; the question is drawn by {@link filesNotice}. */
  readonly ask: (row: FileRow) => void
  /** The delete's question, while one is asked. */
  readonly confirm: ReactElement | null
}

/**
 * Reads the files and keeps what is done with them. `here` is false where there is no cache of this computer's to read
 * (with a server, or hosted): then nothing is read. `asked` reads the files again when it changes (the window's
 * Refresh); `onChanged` is told after a delete or a resumed download ends, so the models listed follow.
 */
export function useModelFiles({ here = true, asked = 0, onChanged, downloads = localDownloads, load = loadModelFiles, remove = deleteModelFile }: {
  here?: boolean
  asked?: number
  onChanged: () => void
  /** Where a resumed download goes: this computer's cache, or a test's. */
  downloads?: ModelDownloads
  load?: typeof loadModelFiles
  remove?: typeof deleteModelFile
}): ModelFiles {
  const [listing, setListing] = useState<ModelFilesListing | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [said, say] = useState<string | null>(null)
  /** The row a delete is asking about, by its key: the question goes if a read meanwhile no longer lists it as deletable. */
  const [asking, setAsking] = useState<string | null>(null)
  const [resuming, setResuming] = useState<Readonly<Record<string, PullProgress | null>>>({})
  const watching = useRef(new Map<string, AbortController>())

  // Only the latest read is taken: one asked before a Refresh or a delete, answering after it, would list files since gone.
  const reads = useMemo(latest, [])
  const read = useCallback(() => {
    if (!here) return
    reads(load(), l => { setListing(l); setProblem(null) }, (e: unknown) => setProblem(e instanceof Error ? e.message : String(e)))
  }, [here, load, reads])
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
  const askingRow = rows.find(r => r.key === asking && rowActions(r).delete) ?? null
  const question = askingRow && deleteAsk(askingRow)
  const confirm = askingRow && question
    ? <Alert open destructive title={question.title} message={question.message} confirmLabel={question.confirmLabel} cancelLabel={question.cancelLabel}
      onCancel={() => setAsking(null)} onConfirm={() => del(askingRow)} />
    : null
  return { read: listing !== null, rows, problem, said, resuming, resume, ask: row => setAsking(row.key), confirm }
}

/** What the files say once, wherever their rows are drawn: a listing that failed, the last delete's or resume's words, and a delete's question. */
export function filesNotice(files: ModelFiles): ReactElement | null {
  if (!files.problem && !files.said && !files.confirm) return null
  return (
    <>
      {files.problem && <p className="studio-failure" role="alert">Studio couldn&apos;t list the model files: {files.problem}</p>}
      {files.said && <p className="desk-text-small" role="status">{files.said}</p>}
      {files.confirm}
    </>
  )
}

/**
 * A table of some of the files, each with its size and its Resume and Delete. `why` adds the reason a file is there, for
 * "Can't be used"; `repo` names each file's repo, where the rows aren't all one model's.
 */
export function filesTable(files: ModelFiles, rows: readonly FileRow[], { label, empty, why = false, repo = false }: {
  label: string
  empty: string
  why?: boolean
  repo?: boolean
}): ReactElement {
  const columns: Column<FileRow>[] = [
    {
      key: 'file', header: 'File',
      render: r => (
        <div className="studio-model-name">
          <span>{r.file}{repo && <span className="desk-text-muted"> {r.repo}</span>}</span>
          {r.status !== 'ready' && !why && <span className="desk-text-caption desk-text-muted">{progressWords(r, files.resuming) ?? statusWords(r)}</span>}
        </div>
      ),
    },
    ...(why ? [{ key: 'why', header: 'Why', render: (r: FileRow) => <span className="desk-text-caption">{unusableWhy(r)}</span> }] : []),
    { key: 'size', header: 'Size', numeric: true, width: '6.5rem', render: fileSizeWords },
    {
      // room for Resume beside Delete only where a row offers it, so a model's files keep their names' width in its detail
      key: 'actions', header: <span className="studio-sr">Actions</span>, width: rows.some(r => rowActions(r).resume) ? '9rem' : '5rem',
      render: r => {
        const can = rowActions(r)
        const busy = r.partial !== null && r.partial.resume in files.resuming
        return (
          <span className="studio-file-actions">
            {can.resume && <Button size="small" disabled={busy} onClick={() => { if (r.partial) files.resume(r.partial.resume) }}>Resume</Button>}
            {can.delete && <Button size="small" intent="destructive" disabled={busy} onClick={() => files.ask(r)}>Delete</Button>}
          </span>
        )
      },
    },
  ]
  return <Table label={label} rows={[...rows]} columns={columns} rowId={r => r.key} empty={empty} />
}

/** A resumed download's progress as its row says it, or null for a row not resuming here. */
export function progressWords(row: FileRow, resuming: Readonly<Record<string, PullProgress | null>>): string | null {
  if (row.partial === null || !(row.partial.resume in resuming)) return null
  const p = resuming[row.partial.resume]
  return p && p.fraction >= 0 ? `${Math.floor(p.fraction * 100)}%` : 'resuming…'
}
