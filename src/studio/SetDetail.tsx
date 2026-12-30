'use client'

import { Button, Led } from '@liberation-data/desk/react'
import type { ReactElement, ReactNode } from 'react'
import { serverOnly } from './api'
import type { CatalogueSet, PullFailure, PullPlan, PullProgress } from './api'
import { PULSE, progressWords, refusalTerms } from './downloads'
import { bytes } from './format'
import type { ModelDownloads } from './modelDownloads'
import { ModelAboutPanel } from './ModelAbout'
import type { FileRow } from './modelFiles'
import { licenseName } from './parts'
import { SERVER_ACCESS, ServerCantDownload } from './ServerAccess'

const KIND: Record<CatalogueSet['kind'], string> = {
  chat: 'Chat', vision: 'Vision', speech: 'Speech', transcription: 'Transcription', image: 'Image', song: 'Sound', video: 'Video',
  embedding: 'Embedding', rerank: 'Rerank',
}

/**
 * A set's kind in its row. One Studio has no window for (speech, embedding or rerank, offered only with a server) is for the server's other
 * apps (fornax-studio#147), as the server's listed models of that kind say (#141).
 */
export function SetKind({ kind }: { kind: CatalogueSet['kind'] }) {
  return serverOnly(kind)
    ? <div className="studio-model-name"><span>{KIND[kind]}</span><span className="desk-text-caption desk-text-muted">For its other apps</span></div>
    : <>{KIND[kind]}</>
}

/** A set's failure in its row: its words, and the terms to accept when a gated repo was refused (none for a refused token). */
export function SetFailureWords({ failure }: { failure: PullFailure }) {
  const terms = refusalTerms(failure, null)
  return (
    <span className="desk-text-caption studio-failure">
      {failure.message}
      {terms && <> <a className="desk-link" href={terms} target="_blank" rel="noreferrer">Accept the terms</a></>}
    </span>
  )
}

/** What was asked of a set's download before it starts, for its detail: the plan, or why it couldn't be had. */
export type PlanRead = { readonly plan: PullPlan } | { readonly problem: string }

/** A set's state as its row has it: the light, the words, and whether the light pulses. */
export interface SetShown {
  readonly color: 'green' | 'amber' | 'red' | 'off'
  readonly words: string
  readonly pulse: boolean
}

/** A part's size and state in the detail's files: its size where known, and how much of it is here. */
export function partWords(p: CatalogueSet['parts'][number]): string {
  const size = p.size >= 0 ? bytes(p.size) : null
  if (p.state === 'PRESENT') return size ? `${size}, downloaded` : 'Downloaded'
  if (p.state === 'PARTIAL') return size ? `${bytes(p.bytesOnDisk)} of ${size}` : `${bytes(p.bytesOnDisk)} so far`
  return size ?? 'Size not known yet'
}

/** What the detail says of the download's size: the plan's words (against the free disk, where known), else why not. */
export function planWords(read: PlanRead | undefined, downloads: ModelDownloads): string {
  if (!read) return 'Asking…'
  return 'plan' in read ? downloads.sizeWords(read.plan) : `Couldn't ask: ${read.problem}`
}

/**
 * A set chosen in Get models (#213), beside the list as an installed model's detail is: what it is (kind, engine, licence
 * and whether its repo is gated, what it does), its files with their sizes, what the download takes against the free
 * disk, its Hugging Face card and the person's notes, and the row's own action (Get, Resume, Cancel or Retry), which
 * does what the row's does. A partial download here can be discarded, which asks first.
 */
export function SetDetail({ set, shown, progress, failure, plan, downloads, action, partials, onDiscard }: {
  set: CatalogueSet
  shown: SetShown
  progress: PullProgress | null
  failure: PullFailure | null
  plan: PlanRead | undefined
  downloads: ModelDownloads
  action: { label: string; run: () => void } | null
  /** Its partial downloads in this computer's cache, to discard; none with a server. */
  partials: readonly FileRow[]
  onDiscard: (row: FileRow) => void
}): ReactElement {
  return (
    <div className="studio-model-detail" aria-label={set.title} role="region">
      <h3 className="studio-model-detail-title">
        {set.title}
        {set.gated && <span className="studio-badge" title="Hugging Face gives it only to those who have accepted its terms">gated</span>}
      </h3>
      <p className="studio-state"><Led color={shown.color} className={shown.pulse ? PULSE : undefined} />{shown.words}</p>
      {progress && <p className="desk-text-caption desk-text-muted">{progressWords(progress)}</p>}
      {failure && (failure.reason === SERVER_ACCESS ? <ServerCantDownload model={set.title} reference={set.id} /> : <SetFailureWords failure={failure} />)}
      {(action || partials.length > 0) && (
        <div className="studio-model-kind-actions">
          {action && <Button size="small" intent={action.label === 'Cancel' ? 'destructive' : 'default'} onClick={action.run}>{action.label}</Button>}
          {partials.map(r => (
            <Button key={r.key} size="small" intent="destructive" aria-label={`Discard ${r.file}`} onClick={() => onDiscard(r)}>Discard</Button>
          ))}
        </div>
      )}
      <dl className="studio-facts">
        <Fact term="Kind"><SetKind kind={set.kind} /></Fact>
        <Fact term="Engine">{set.engine}</Fact>
        {set.license && <Fact term="Licence"><span title={set.license}>{licenseName(set.license)}</span></Fact>}
        {set.gated && (
          <Fact term="Gated">
            Accept its terms on Hugging Face first{set.termsUrl && <>: <a className="desk-link" href={set.termsUrl} target="_blank" rel="noreferrer">its terms</a></>}
          </Fact>
        )}
        {set.capabilities && set.capabilities.length > 0 && <Fact term="Does">{set.capabilities.join(', ')}</Fact>}
        {set.state !== 'PRESENT' && <Fact term="Download">{planWords(plan, downloads)}</Fact>}
      </dl>
      <section className="studio-model-kind" aria-label="Files">
        <h4 className="studio-model-kind-title">Files</h4>
        <ul className="studio-set-files">
          {set.parts.map(p => (
            <li key={`${p.repo}/${p.file}`}>
              <span>{p.file} <span className="desk-text-muted">{p.repo}</span></span>
              <span className="desk-text-caption desk-text-muted">{partWords(p)}</span>
            </li>
          ))}
        </ul>
      </section>
      <ModelAboutPanel key={set.id} id={set.id} />
    </div>
  )
}

function Fact({ term, children }: { term: string; children: ReactNode }) {
  return <><dt className="desk-text-muted">{term}</dt><dd>{children}</dd></>
}
