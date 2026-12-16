'use client'

import { Button, Checkbox, Sheet, Spinner, Table, TextField } from '@liberation-data/desk/react'
import type { Column } from '@liberation-data/desk/react'
import { useEffect, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { browseFinetunes, planFinetune } from './api'
import type { PullFailure, PullProgress } from './api'
import type { Anatomy, AnatomyPart } from './anatomyLayout'
import { progressWords } from './downloads'
import { browseSummary, browseWords, choose, countWords, repoToRead, stillListed, termsWords } from './finetuneChoices'
import type { FinetuneAsk, FinetuneFound } from './finetuneChoices'
import { postStream } from './sse'
import type { StreamEvent } from './sse'

/** How long the field waits after a key before it searches, so a word typed is one search, not one a letter. */
export const BROWSE_WAIT_MS = 300

/** What a search of the Hub has found: the words it was for, so results for earlier words are known as such. */
export type Browsed = { state: 'reading'; last: Browsed | null } | { state: 'read'; words: string; repos: readonly FinetuneFound[] } | { state: 'failed'; why: string }

/** The Hub's fine-tunes of the set for the words, searched once typing pauses; an answer to earlier words is dropped. */
export function useBrowse(base: string, words: string): Browsed {
  const [browsed, setBrowsed] = useState<Browsed>({ state: 'reading', last: null })
  useEffect(() => {
    const stop = new AbortController()
    setBrowsed(b => ({ state: 'reading', last: b.state === 'reading' ? b.last : b }))
    const timer = window.setTimeout(() => {
      browseFinetunes(base, words, stop.signal).then(
        repos => { if (!stop.signal.aborted) setBrowsed({ state: 'read', words, repos }) },
        (e: unknown) => { if (!stop.signal.aborted) setBrowsed({ state: 'failed', why: e instanceof Error ? e.message : String(e) }) },
      )
    }, BROWSE_WAIT_MS)
    return () => { window.clearTimeout(timer); stop.abort() }
  }, [base, words])
  return browsed
}

/** The results to list while a search runs: the last ones read, so the list doesn't empty and refill at every word. */
export const browsedRepos = (b: Browsed): readonly FinetuneFound[] =>
  b.state === 'read' ? b.repos : b.state === 'reading' && b.last?.state === 'read' ? b.last.repos : []

const FOUND_COLUMNS: readonly Column<FinetuneFound>[] = [
  { key: 'repo', header: 'Repo', render: f => (
    <>
      <span className="studio-finetune-repo">{f.repo}</span>
      <span className="studio-finetune-terms desk-text-small desk-text-muted">{termsWords(f)}</span>
    </>
  ) },
  { key: 'downloads', header: 'Downloads', numeric: true, align: 'end', render: f => countWords(f.downloads) },
  { key: 'likes', header: 'Likes', numeric: true, align: 'end', render: f => countWords(f.likes) },
]

/**
 * Asks for the fine-tune's repo, to read its parts against a catalogue set's: a repo or its page pasted, or one chosen
 * from the Hub's fine-tunes of the set that match the words typed (fornax-studio#305). Only what the Hub lists is shown,
 * each with its downloads, likes, licence and whether it is gated, before anything downloads.
 */
export function FinetuneSheet({ set, onCancel, onRead }: { set: Pick<Anatomy, 'id' | 'name'>; onCancel: () => void; onRead: (repo: string) => void }): ReactElement {
  const [typed, setTyped] = useState('')
  const [chosen, setChosen] = useState<string | null>(null)
  const words = browseWords(typed)
  const browsed = useBrowse(set.id, words)
  const repos = browsedRepos(browsed)
  const listed = stillListed(chosen, repos)
  const repo = repoToRead(typed, listed)
  return (
    <Sheet
      open
      onDismiss={onCancel}
      title={`Use a fine-tune of ${set.name}`}
      description={`Search Hugging Face for fine-tunes of ${set.name}, or paste a repo. Studio matches the repo’s files to this set’s parts and takes the rest from the set. Nothing downloads until you pull.`}
      actions={<>
        <Button onClick={onCancel}>Cancel</Button>
        <Button intent="default" disabled={repo === null} onClick={() => repo && onRead(repo)}>Read its parts</Button>
      </>}
    >
      <div className="studio-finetune-browse">
      <TextField label="Search, or paste a repo" placeholder="Words, or owner/name" autoComplete="off" spellCheck={false} value={typed}
        onChange={e => { setTyped(e.target.value); setChosen(null) }} help="Words to search for, owner/name, or its page on huggingface.co" />
      {/* no table without results: the words under it say why there are none */}
      {repos.length > 0 && (
        <div className="studio-finetune-found" aria-busy={browsed.state === 'reading'}>
          <Table label={`Fine-tunes of ${set.name} on Hugging Face`} rows={repos} columns={FOUND_COLUMNS} rowId={f => f.repo}
            selection="single" selected={listed} onSelect={id => setChosen(id)} onActivate={id => onRead(id)} />
        </div>
      )}
      <BrowseWords browsed={browsed} repos={repos} set={set.name} />
      </div>
    </Sheet>
  )
}

function BrowseWords({ browsed, repos, set }: { browsed: Browsed; repos: readonly FinetuneFound[]; set: string }) {
  if (browsed.state === 'failed') return <p className="studio-failure-inline" role="alert">Studio couldn’t search Hugging Face: {browsed.why}</p>
  if (browsed.state === 'reading') return <Spinner className="desk-text-small" size="small" label="Searching Hugging Face" showLabel />
  return <p className="desk-text-small desk-text-muted" role="status">{browseSummary(repos, browsed.words, set)}</p>
}

/** A plan read is kept with the ask it answers, so whether it is current is read off the ask, not off when an effect ran. */
export type Planned = { state: 'reading'; last: Anatomy | null } | { state: 'read'; plan: Anatomy; ask: FinetuneAsk } | { state: 'failed'; why: string; last: Anatomy | null }

const lastOf = (p: Planned): Anatomy | null => (p.state === 'read' ? p.plan : p.last)

/** The plan for an ask, read again whenever the ask changes, the last one shown meanwhile; an answer to an earlier ask is dropped. */
export function usePlan(ask: FinetuneAsk): Planned {
  const [planned, setPlanned] = useState<Planned>({ state: 'reading', last: null })
  useEffect(() => {
    const stop = new AbortController()
    setPlanned(p => ({ state: 'reading', last: lastOf(p) }))
    planFinetune(ask, stop.signal).then(
      plan => { if (!stop.signal.aborted) setPlanned({ state: 'read', plan, ask }) },
      (e: unknown) => { if (!stop.signal.aborted) setPlanned(p => ({ state: 'failed', why: e instanceof Error ? e.message : String(e), last: lastOf(p) })) },
    )
    return () => stop.abort()
  }, [ask])
  return planned
}

/**
 * The plan to draw, and whether it answers the ask as it is now. While a new ask is read, or after reading it failed, the
 * last plan stays on the plate, but it is not what the choices now say, so it can't be pulled; nor can a plan read for an
 * earlier ask, in the render after a choice and before its read begins.
 */
export const shownPlan = (planned: Planned, ask: FinetuneAsk): { plan: Anatomy | null; current: boolean } =>
  ({ plan: lastOf(planned), current: planned.state === 'read' && planned.ask === ask })

/**
 * What PlanFooter is keyed by, so another choice starts again unaccepted and unpulled: the reference and the parts kept,
 * as keeping a part from the base set changes what is pulled but not the reference.
 */
export const planKey = (plan: Pick<Anatomy, 'reference' | 'keep'>): string => `${plan.reference ?? ''} keep ${(plan.keep ?? []).join(',')}`

/** A choice of a part, as the plate's notes make it: the ask with it. */
export const choosing = (ask: FinetuneAsk, setAsk: (a: FinetuneAsk) => void) => (part: AnatomyPart, value: string) => setAsk(choose(ask, part, value))

/** A fine-tune's pull; once done, the short name the backend gave it to run by (fornax4j#980), null where it gave none. */
export type Pull = { state: 'idle' } | { state: 'pulling'; progress: PullProgress | null } | { state: 'failed'; why: string } | { state: 'done'; name: string | null }

/** What a pull event makes of the pull; an event that isn't progress, error or done leaves it as it was. */
export const pullAfter = (pull: Pull, e: StreamEvent): Pull =>
  e.event === 'progress' ? { state: 'pulling', progress: e.data as PullProgress }
    : e.event === 'error' ? { state: 'failed', why: (e.data as PullFailure).message }
      : e.event === 'done' ? { state: 'done', name: doneName(e.data) }
        : pull

/** The short name a pull's done event says (fornax4j#980); null from a backend that names none, or a name that isn't text. */
const doneName = (data: unknown): string | null => {
  const name = (data as { name?: unknown } | null)?.name
  return typeof name === 'string' && name.trim() ? name : null
}

/** What Studio says once a fine-tune is pulled: where it is, by the name it runs by where the backend gave one. */
export const pulledWords = (name: string | null): string =>
  name ? `Pulled. It’s in Models as “${name}”.` : 'Pulled. It’s in Models.'

/** A stream that ends with the pull still going said neither done nor error: say so, rather than showing progress for ever. */
export const pullEnded = (pull: Pull): Pull =>
  pull.state === 'pulling' ? { state: 'failed', why: 'the connection ended before it said it was done. The download may go on in the backend: Get models lists it.' } : pull

/**
 * Under a plan: the refusal or the licence to accept, then Back and Pull. Pull downloads what the plan names, with its
 * progress here; the download goes on in the backend if the window closes, and Get models lists it. Keyed by planKey, so
 * another choice starts again unaccepted and unpulled (watching an earlier pull stops; it goes on). Pull waits while the
 * plan is `stale`: being read again, or not read again for the latest choice.
 */
export function PlanFooter({ plan, stale, onBack }: { plan: Anatomy; stale: boolean; onBack: () => void }): ReactElement {
  const [accepted, setAccepted] = useState(false)
  const [pull, setPull] = useState<Pull>({ state: 'idle' })
  const stop = useRef<AbortController | null>(null)
  useEffect(() => () => stop.current?.abort(), [])
  const start = () => {
    if (!plan.reference) return
    const abort = new AbortController()
    stop.current = abort
    setPull({ state: 'pulling', progress: null })
    postStream('/api/models/pull', { id: plan.reference, keep: plan.keep ?? [] }, e => setPull(p => pullAfter(p, e)), abort.signal)
      .then(() => { if (!abort.signal.aborted) setPull(pullEnded) })
      .catch((err: unknown) => { if (!abort.signal.aborted) setPull({ state: 'failed', why: err instanceof Error ? err.message : String(err) }) })
  }
  const pulling = pull.state === 'pulling'
  return (
    <footer className="studio-anatomy-foot">
      {plan.reference && (
        <Checkbox checked={accepted} onChange={setAccepted} disabled={pulling || pull.state === 'done'} label="I accept this fine-tune’s licence"
          description={`${plan.license ?? 'Its card states no licence: ticking this says you have read the card and accept its terms.'}${plan.license ? ', as its card states it.' : ''} Studio accepts nothing for you.${plan.gated ? ' Its repo is gated: the Hugging Face token it is downloaded with (on a server, the server’s) must be able to read it.' : ''}`} />
      )}
      <PullWords pull={pull} />
      <div className="studio-anatomy-actions">
        <Button onClick={onBack} disabled={pulling}>Back to the set</Button>
        <Button intent="default" disabled={!plan.reference || !accepted || stale || pulling || pull.state === 'done'} onClick={start}>Pull</Button>
      </div>
    </footer>
  )
}

function PullWords({ pull }: { pull: Pull }) {
  if (pull.state === 'pulling') return <p className="desk-text-small" role="status">{pull.progress ? progressWords(pull.progress) : 'Starting the download…'}</p>
  if (pull.state === 'failed') return <p className="desk-text-small studio-failure" role="alert">Couldn’t pull it: {pull.why}</p>
  if (pull.state === 'done') return <p className="desk-text-small" role="status">{pulledWords(pull.name)}</p>
  return null
}
