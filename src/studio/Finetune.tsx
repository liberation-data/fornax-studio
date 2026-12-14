'use client'

import { Button, Checkbox, Sheet, TextField } from '@liberation-data/desk/react'
import { useEffect, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { planFinetune } from './api'
import type { PullFailure, PullProgress } from './api'
import type { Anatomy, AnatomyPart } from './anatomyLayout'
import { progressWords } from './downloads'
import { choose, repoOf } from './finetuneChoices'
import type { FinetuneAsk } from './finetuneChoices'
import { postStream } from './sse'
import type { StreamEvent } from './sse'

/** Asks for the fine-tune's repo, to read its parts against a catalogue set's. */
export function FinetuneSheet({ set, onCancel, onRead }: { set: Pick<Anatomy, 'id' | 'name'>; onCancel: () => void; onRead: (repo: string) => void }): ReactElement {
  const [typed, setTyped] = useState('')
  const repo = repoOf(typed)
  return (
    <Sheet
      open
      onDismiss={onCancel}
      title={`Use a fine-tune of ${set.name}`}
      description={`Studio reads the repo’s files and matches them to ${set.name}’s parts. Parts it doesn’t have come from ${set.name}. Nothing downloads until you pull.`}
      actions={<>
        <Button onClick={onCancel}>Cancel</Button>
        <Button intent="default" disabled={repo === null} onClick={() => repo && onRead(repo)}>Read its parts</Button>
      </>}
    >
      <TextField label="Repo on Hugging Face" placeholder="owner/name" autoComplete="off" spellCheck={false} value={typed}
        onChange={e => setTyped(e.target.value)} help="owner/name, or its page on huggingface.co"
        onKeyDown={e => { if (e.key === 'Enter' && repo) onRead(repo) }} />
    </Sheet>
  )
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

export type Pull = { state: 'idle' } | { state: 'pulling'; progress: PullProgress | null } | { state: 'failed'; why: string } | { state: 'done' }

/** What a pull event makes of the pull; an event that isn't progress, error or done leaves it as it was. */
export const pullAfter = (pull: Pull, e: StreamEvent): Pull =>
  e.event === 'progress' ? { state: 'pulling', progress: e.data as PullProgress }
    : e.event === 'error' ? { state: 'failed', why: (e.data as PullFailure).message }
      : e.event === 'done' ? { state: 'done' }
        : pull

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
  if (pull.state === 'done') return <p className="desk-text-small" role="status">Pulled. It’s in Models under its own name.</p>
  return null
}
