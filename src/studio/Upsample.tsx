'use client'

import { Button, Checkbox } from '@liberation-data/desk/react'
import { useEffect, useRef, useState } from 'react'
import { planPull } from './api'
import type { PullFailure, Upsampler } from './api'
import { BeforeDownload } from './BeforeDownload'
import type { Asking } from './BeforeDownload'
import { progressWords } from './downloads'
import { pullAfter, pullEnded } from './Finetune'
import type { Pull } from './Finetune'
import { localDownloads } from './modelDownloads'
import { postStream } from './sse'

/**
 * What the checkbox says, by where the image is drawn. That the upsampler isn't on this computer's disk is said beside
 * what gets it, not here: a disabled checkbox's words are dimmed, and that is the line the person needs to read.
 */
export function upsampleWords(u: Upsampler, server: string | null): string {
  if (server) return `${server} rewrites it with its own copy of the prompt upsampler, which it needs downloaded there: ${u.command}.`
  return 'The prompt upsampler writes a detailed prompt from yours, and the image is drawn from that. It runs before the image model loads, so the image takes longer.'
}

/** Whether the checkbox can be ticked: with a server, the server decides; here, only with the upsampler on disk. */
export const canUpsample = (u: Upsampler, server: string | null): boolean => server != null || u.onDisk !== false

/**
 * The image form's prompt upsampler (fornax-studio#226): a checkbox, for a model whose preset has one, that has it rewrite
 * the prompt before the image is drawn; and where it isn't on this computer's disk, what gets it. `canPull` is whether
 * Studio downloads here (not hosted, not with a server); otherwise the command to run is said instead. The download is
 * keyed by its pull, so another model's upsampler starts unasked and unpulled rather than showing this one's.
 */
export function UpsampleField({ upsampler, checked, onChange, disabled, server, canPull, onPulled }: {
  upsampler: Upsampler
  checked: boolean
  onChange: (on: boolean) => void
  disabled: boolean
  server: string | null
  canPull: boolean
  onPulled: () => void
}) {
  const can = canUpsample(upsampler, server)
  const missing = server == null && upsampler.onDisk === false
  return (
    <div className="studio-upsample">
      <Checkbox checked={checked && can} onChange={onChange} disabled={disabled || !can} label="Rewrite the prompt first"
        description={upsampleWords(upsampler, server)} />
      {missing && (canPull && upsampler.pull
        ? <>
          <p className="desk-text-small">It needs the prompt upsampler, which isn’t downloaded.</p>
          <UpsamplerPull key={`${upsampler.pull.id} ${upsampler.pull.with.join(',')}`} upsampler={upsampler} pull={upsampler.pull} disabled={disabled} onPulled={onPulled} />
        </>
        : <p className="desk-text-small">It needs the prompt upsampler, which isn’t downloaded. To get it, run <code>{upsampler.command}</code>.</p>)}
    </div>
  )
}

/**
 * The upsampler's download: Get models' sheet before it (its size against free disk, its licence, a Hub refusal with
 * the token), then its progress here until it is on disk, when `onPulled` has the models listed again. Closing the form
 * stops watching, not the download, which goes on in the backend (Get models lists it).
 */
export function UpsamplerPull({ upsampler, pull: wanted, disabled, onPulled }: {
  upsampler: Upsampler
  pull: { id: string; with: readonly string[] }
  disabled: boolean
  onPulled: () => void
}) {
  const [asking, setAsking] = useState<Omit<Asking, 'set'> | null>(null)
  const [pull, setPull] = useState<Pull>({ state: 'idle' })
  const stop = useRef<AbortController | null>(null)
  useEffect(() => () => stop.current?.abort(), [])
  // A reply after Cancel opens nothing.
  const ask = () => {
    setAsking({ plan: null, failure: null })
    planPull(wanted.id, wanted.with).then(
      plan => setAsking(a => a && { ...a, plan }),
      (e: unknown) => {
        const { failure, message } = e as Error & { failure?: PullFailure }
        setAsking(a => a && { ...a, failure: failure ?? { id: wanted.id, reason: 'IO', message } })
      })
  }
  const start = () => {
    setAsking(null)
    const abort = new AbortController()
    stop.current = abort
    setPull({ state: 'pulling', progress: null })
    // Cancelled from Get models, which lists it under the set: no failure, and it is offered again.
    postStream('/api/models/pull', { id: wanted.id, with: wanted.with },
      e => setPull(p => e.event === 'cancelled' ? { state: 'idle' } : pullAfter(p, e)), abort.signal)
      .then(() => { if (!abort.signal.aborted) setPull(pullEnded) })
      .catch((err: unknown) => { if (!abort.signal.aborted) setPull({ state: 'failed', why: err instanceof Error ? err.message : String(err) }) })
  }
  const done = pull.state === 'done'
  useEffect(() => { if (done) onPulled() }, [done, onPulled])
  const set = { title: upsampler.title ?? 'the prompt upsampler', license: upsampler.license, gated: false, termsUrl: null }
  return (
    <>
      {pull.state === 'pulling'
        ? <p className="desk-text-small" role="status">{pull.progress ? progressWords(pull.progress) : 'Starting the download…'}</p>
        : done
          ? <p className="desk-text-small" role="status">Downloaded.</p>
          : <Button size="small" disabled={disabled} onClick={ask}>Download the upsampler…</Button>}
      {pull.state === 'failed' && <p className="desk-text-small studio-failure" role="alert">Couldn’t download it: {pull.why}</p>}
      {asking && (
        <BeforeDownload asking={{ ...asking, set }} downloads={localDownloads} lastDownload={undefined} onCancel={() => setAsking(null)}
          onGet={start} onTokenChanged={ask} />
      )}
    </>
  )
}
