'use client'

import { Button, Led, Section, Table } from '@liberation-data/desk/react'
import type { Column } from '@liberation-data/desk/react'
import { useMemo } from 'react'
import type { AddedModel } from './addedModels'
import type { PullFailure, PullProgress } from './api'
import { PULSE, progressWords } from './downloads'
import { SERVER_ACCESS, ServerCantDownload } from './ServerAccess'

/**
 * An added model's name in words: its reference without the commit, so two quants of one repo are told apart (in the
 * Copy button's name too) and the row's own reference still shows the revision.
 */
export const unpinned = (ref: string): string => ref.replace(/@[^:]*/, '')

/** A model added by reference, in words and a light: downloading, failed, downloaded, or not (yet, or any more). */
export function addedState(m: AddedModel, p: PullProgress | undefined, failure: PullFailure | undefined, downloaded: boolean,
  pulling = false): { color: 'green' | 'amber' | 'off' | 'red'; words: string } {
  if (p) return { color: 'amber', words: p.fraction >= 0 ? `Downloading ${Math.round(p.fraction * 100)}%` : 'Downloading' }
  if (failure) return { color: 'red', words: 'Failed' }
  // asked for by this page, before any progress has come
  if (pulling && !downloaded) return { color: 'amber', words: 'Downloading…' }
  if (downloaded) return { color: 'green', words: m.server ? 'On the server' : 'In the cache' }
  return { color: 'off', words: m.server ? 'Added' : 'Not in the cache' }
}

/** Nothing being pulled: one set, so the columns aren't drawn anew each time for want of one. */
const NONE_PULLING: ReadonlySet<string> = new Set()

/**
 * "Added by you": the models added by reference, each with the licence its card stated when it was accepted and a link to
 * its card; while one downloads, its progress and Cancel; else Get (which asks the Hub and the licence's tick again) and
 * Remove, which forgets it here and leaves its files where they are.
 */
export function AddedByYou({ models, progress, failures, downloaded, pulling = NONE_PULLING, onGet, onCancel, onRemove }: {
  models: readonly AddedModel[]
  progress: Readonly<Record<string, PullProgress>>
  failures: Readonly<Record<string, PullFailure>>
  downloaded: (m: AddedModel) => boolean
  /** The references this window is pulling or watching, progress or not yet. */
  pulling?: ReadonlySet<string>
  onGet: (m: AddedModel) => void
  onCancel: (m: AddedModel) => void
  onRemove: (m: AddedModel) => void
}) {
  const columns = useMemo<Column<AddedModel>[]>(() => [
    {
      key: 'state', header: 'State', width: '9.5rem',
      render: m => {
        const s = addedState(m, progress[m.ref], failures[m.ref], downloaded(m), pulling.has(m.ref))
        // amber is downloading alone here, and pulses as a catalogue set's light does (#213)
        return <span className="studio-state"><Led color={s.color} className={s.color === 'amber' ? PULSE : undefined} />{s.words}</span>
      },
    },
    {
      key: 'ref', header: 'Model', width: '45%',
      render: m => {
        const p = progress[m.ref]
        const failure = failures[m.ref]
        return (
          <div className="studio-model-name">
            <span><code>{m.ref}</code></span>
            {p ? (
              <>
                <div className="studio-meter-track" role="progressbar" aria-label={`Downloading ${m.ref}`}
                  aria-valuemin={0} aria-valuemax={100} aria-valuenow={p.fraction >= 0 ? Math.round(p.fraction * 100) : undefined}>
                  <div className="studio-meter-fill" style={{ width: `${Math.max(0, p.fraction) * 100}%` }} />
                </div>
                <span className="desk-text-caption desk-text-muted">{progressWords(p)}</span>
              </>
            ) : failure?.reason === SERVER_ACCESS ? (
              <ServerCantDownload model={unpinned(m.ref)} reference={m.ref} />
            ) : failure ? (
              <span className="desk-text-caption studio-failure">{failure.message}</span>
            ) : (
              <span className="desk-text-caption desk-text-muted">{m.files.join(', ')}</span>
            )}
          </div>
        )
      },
    },
    {
      key: 'license', header: 'Licence', width: '25%',
      render: m => (
        <div className="studio-model-name">
          <span>{m.license ?? 'Not stated'}</span>
          <span className="desk-text-caption">
            <a className="desk-link" href={m.cardUrl} target="_blank" rel="noreferrer">Card<span className="studio-sr"> of {m.ref}</span></a>
            {m.licenseLink && <> · <a className="desk-link" href={m.licenseLink} target="_blank" rel="noreferrer">Licence<span className="studio-sr"> of {m.ref}</span></a></>}
          </span>
        </div>
      ),
    },
    {
      key: 'action', header: <span className="studio-sr">Actions</span>, width: '10rem', align: 'end',
      render: m => progress[m.ref]
        ? <Button size="small" intent="destructive" onClick={() => onCancel(m)} aria-label={`Cancel downloading ${m.ref}`}>Cancel</Button>
        : (
          <span className="studio-added-actions">
            {!downloaded(m) && <Button size="small" onClick={() => onGet(m)} aria-label={`Get ${m.ref}`}>Get</Button>}
            <Button size="small" intent="quiet" onClick={() => onRemove(m)} aria-label={`Remove ${m.ref} from this list`}>Remove</Button>
          </span>
        ),
    },
  ], [progress, failures, downloaded, pulling, onGet, onCancel, onRemove])

  return (
    <Section title="Added by you">
      <Table label="Models added by you" rows={[...models]} columns={columns} rowId={m => m.ref} empty="" />
      <p className="desk-text-caption desk-text-muted">Remove forgets a model here: its files stay where they are.</p>
    </Section>
  )
}
