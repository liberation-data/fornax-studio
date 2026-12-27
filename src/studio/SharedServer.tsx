'use client'

import { Alert, Button, Section } from '@liberation-data/desk/react'
import { useRef, useState } from 'react'
import { stopSharedServer } from './api'
import type { Placement, StopResult } from './api'
import { changing, keepServerChoice, switchedWords, useChanging, useFocusBack, useSaid, useServerChoice } from './ServerChoice'
import type { ServerChoiceState } from './ServerChoice'
import { usePlacement } from './usePlacement'

/** The confirmation before Stop server, in the words decided on fornax4j#1205. Cancel is the default. */
export const STOP_ASK = {
  title: 'Stop the shared server?',
  message: 'Other apps using it lose their models too.',
  confirmLabel: 'Stop server',
  cancelLabel: 'Cancel',
}

/** What Stop server says it did: the backend's outcome, with the reason when the server couldn't be stopped. */
export function stopWords(r: StopResult): string {
  if (r.outcome === 'stopped') return `Stopped the shared server${r.pid ? ` (pid ${r.pid})` : ''}.`
  if (r.outcome === 'not_running') return 'The shared server wasn’t running.'
  return `Couldn’t stop the shared server: ${r.reason}`
}

/**
 * Whether Studio stays off the shared server after Stop server: it does once the server is gone (stopped, or not
 * running), so nothing Studio asks starts it again; it goes back to a server that couldn't be stopped, which still runs.
 */
export const staysStopped = (r: StopResult): boolean => r.outcome !== 'could_not_stop'

/** What the Server area says of the shared server: held off it (stopped), or joined, or why it couldn't be joined. */
export function serverWords(s: ServerChoiceState, placement: Placement | null | undefined): string {
  if (s.held) return 'The shared server is stopped. Studio won’t start it again until you start it here.'
  if (placement?.shared && placement.notJoined) return `Studio couldn’t join the shared server: ${placement.notJoined}`
  if (placement?.shared && placement.server) return `Studio uses the shared Fornax4j server, at ${placement.server}. Other apps on this computer use it too.`
  return 'Studio uses the shared Fornax4j server. Other apps on this computer use it too.'
}

/** What the desktop app lends the Server area: holding Studio off the shared server, and ending that. */
export interface Holding {
  holdShared(): Promise<ServerChoiceState | null>
  resumeShared(): Promise<ServerChoiceState | null>
}

/** Studio back on the shared server (Start server), the state kept for every window: `then`, and why not, if it didn't start. */
export function resumed(resumeShared: Holding['resumeShared'], then: string, keep = keepServerChoice): Promise<string> {
  return resumeShared().then(s => {
    keep(s)
    return s?.failed ? `${then} Studio’s backend didn’t start again: ${s.failed}` : then
  })
}

/** Start server: Studio back on the shared server, the state kept for every window; says so, or why it didn't start. */
export function startShared(resumeShared: Holding['resumeShared'], keep = keepServerChoice): Promise<string> {
  return resumeShared().then(s => {
    keep(s)
    return s ? switchedWords(s) : 'Couldn’t start the shared server: the desktop app refused.'
  })
}

/**
 * Stop server, after its confirmation: Studio held off the shared server first (the app starts the backend again on no
 * engine that joins it, so nothing Studio asks starts it again), then the backend asked to stop it (`stop`, its POST
 * /api/server/stop, through the studio's server as every request is, with the launch's secret). Answers what to say. A
 * server that couldn't be stopped, or a request that failed, leaves the server running, so Studio goes back to it.
 */
export async function stopShared(native: Holding, stop: () => Promise<StopResult> = stopSharedServer, keep = keepServerChoice): Promise<string> {
  try {
    const held = await native.holdShared()
    keep(held)
    if (!held || held.failed) return `Couldn’t stop the shared server: ${held?.failed ?? 'the desktop app refused.'}`
    let result: StopResult
    try {
      result = await stop()
    } catch (e) {
      return await resumed(native.resumeShared, `Couldn’t stop the shared server: ${e instanceof Error ? e.message : String(e)}`, keep)
    }
    return staysStopped(result) ? stopWords(result) : await resumed(native.resumeShared, stopWords(result), keep)
  } catch (e) {
    return `Couldn’t stop the shared server: ${e instanceof Error ? e.message : String(e)}`
  }
}

/**
 * Memory's Server area, in the desktop app while Settings → Server chooses Shared (fornax4j#1205 step 3): where the
 * shared server is, and Stop server, which asks first. To stop it, the app first starts the backend again off the shared
 * server (held), so nothing Studio asks starts it again; then the backend stops it (POST /api/server/stop), and this says
 * what happened. Stopped, it says so, with Start server, which joins it again, or starts it. One that couldn't be stopped
 * still runs, so Studio goes back to it.
 */
export function SharedServerArea() {
  const native = typeof window !== 'undefined' ? window.studioNative : undefined
  const state = useServerChoice()
  const placement = usePlacement(state)
  const [asking, setAsking] = useState(false)
  const busy = useChanging()
  const [said, setSaid] = useSaid(state, busy)
  const actions = useRef<HTMLDivElement>(null)
  const changesHere = useFocusBack(busy, actions, 'button')
  if (!state || state.by !== 'settings' || state.engine !== 'shared' || !native?.holdShared || !native.resumeShared) return null
  const { holdShared, resumeShared } = native

  const stop = () => {
    setAsking(false)
    changesHere()
    void changing(() => {
      setSaid('Stopping the shared server…')
      return stopShared({ holdShared, resumeShared }).then(setSaid)
    })
  }
  const start = () => {
    changesHere()
    void changing(() => {
      setSaid('Starting the shared server…')
      return startShared(resumeShared)
        .then(setSaid, (e: unknown) => setSaid(`Couldn’t start the shared server: ${e instanceof Error ? e.message : String(e)}`))
    })
  }
  return (
    <Section title="Server">
      <p className="desk-text-small">{serverWords(state, placement)}</p>
      <div ref={actions} className="studio-get-token-actions">
        {state.held
          ? <Button size="small" disabled={busy} onClick={start}>Start server</Button>
          : <Button size="small" intent="destructive" disabled={busy} onClick={() => setAsking(true)}>Stop server</Button>}
      </div>
      <span className="desk-text-small desk-text-muted" role="status">{said}</span>
      {asking && <Alert open destructive {...STOP_ASK} onCancel={() => setAsking(false)} onConfirm={() => void stop()} />}
    </Section>
  )
}
