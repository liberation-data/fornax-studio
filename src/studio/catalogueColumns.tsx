'use client'

import { Button, Led } from '@liberation-data/desk/react'
import type { Column } from '@liberation-data/desk/react'
import type { CatalogueSet, PullFailure, PullProgress } from './api'
import { PULSE, progressWords, setAction, setFailure, setStateOf } from './downloads'
import type { SetStage } from './downloads'
import { bytes, partsWords } from './format'
import { licenseName } from './parts'
import { SERVER_ACCESS, ServerCantDownload } from './ServerAccess'
import { SetFailureWords, SetKind } from './SetDetail'

/** What Get models' rows are drawn from: each set's stage, this window's progress and failures, and what its action does. */
export interface CatalogueRows {
  readonly stageOf: (s: CatalogueSet) => SetStage
  readonly progress: Readonly<Record<string, PullProgress>>
  readonly failures: Readonly<Record<string, PullFailure>>
  readonly pulling: ReadonlySet<string>
  /** Does the row's action: Cancel cancels; Get, Resume and Retry open the sheet before a download. */
  readonly act: (s: CatalogueSet, action: NonNullable<ReturnType<typeof setAction>>) => void
}

/** Get models' columns (#213): the state's light (pulsing while it downloads) and words, the set, its kind, and its action. */
export function catalogueColumns({ stageOf, progress, failures, pulling, act }: CatalogueRows): Column<CatalogueSet>[] {
  return [
    {
      key: 'state', header: 'State', width: '9.5rem',
      render: s => {
        const st = setStateOf(s, stageOf(s), progress[s.id] ?? null)
        return <span className="studio-state"><Led color={st.color} className={st.pulse ? PULSE : undefined} />{st.words}</span>
      },
    },
    { key: 'title', header: 'Model', width: '50%', render: s => <SetName s={s} progress={progress[s.id]} failure={setFailure(s, failures[s.id], pulling.has(s.id))} /> },
    { key: 'kind', header: 'Kind', width: '6rem', render: s => <SetKind kind={s.kind} /> },
    {
      key: 'action', header: <span className="studio-sr">Action</span>, width: '6.5rem', align: 'end',
      render: s => {
        const action = setAction(s, stageOf(s))
        return action && <Button size="small" intent={action === 'Cancel' ? 'destructive' : undefined} onClick={() => act(s, action)}>{action}</Button>
      },
    },
  ]
}

/** A set's name in its row, with its licence and gated badges, and under it its progress, its failure, or its files. */
function SetName({ s, progress: p, failure }: { s: CatalogueSet; progress: PullProgress | undefined; failure: PullFailure | null }) {
  return (
    <div className="studio-model-name">
      <span>
        {s.title}
        {s.license && <span className="studio-badge" title={s.license}>{licenseName(s.license)}</span>}
        {s.gated && <span className="studio-badge" title="Hugging Face gives it only to those who have accepted its terms">gated</span>}
      </span>
      {p ? (
        <>
          <div className="studio-meter-track" role="progressbar" aria-label={`Downloading ${s.title}`}
            aria-valuemin={0} aria-valuemax={100} aria-valuenow={p.fraction >= 0 ? Math.round(p.fraction * 100) : undefined}>
            <div className="studio-meter-fill" style={{ width: `${Math.max(0, p.fraction) * 100}%` }} />
          </div>
          <span className="desk-text-caption desk-text-muted">{progressWords(p)}</span>
        </>
      ) : failure?.reason === SERVER_ACCESS ? (
        <ServerCantDownload model={s.title} reference={s.id} />
      ) : failure ? (
        <SetFailureWords failure={failure} />
      ) : (
        <span className="desk-text-caption desk-text-muted">
          {partsWords(s.parts)}
          {s.state === 'PARTIAL' && ` · ${bytes(s.bytesOnDisk)} so far`}
        </span>
      )}
    </div>
  )
}
