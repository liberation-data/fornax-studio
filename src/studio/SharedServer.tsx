'use client'

import { Alert, Button, Section } from '@liberation-data/desk/react'
import { useRef, useState } from 'react'
import type { RefObject } from 'react'
import type { Placement } from './api'
import { stoppedIn, useFocusBack, useServerChoice } from './ServerChoice'
import type { ServerChoiceState } from './ServerChoice'
import { usePlacement } from './usePlacement'

/** The confirmation before Stop server, in the words decided on fornax4j#1205. Cancel is the default. */
export const STOP_ASK = {
  title: 'Stop the shared server?',
  message: 'Other apps using it lose their models too.',
  confirmLabel: 'Stop server',
  cancelLabel: 'Cancel',
}

/** What the Server area says of the shared server, as the backend's placement says: stopped, or joined, or why it couldn't be joined. */
export function serverWords(placement: Placement | null | undefined): string {
  if (stoppedIn(placement)) return 'The shared server is stopped. Studio won’t start it again until you start it here.'
  if (placement?.shared && placement.notJoined) return `Studio couldn’t join the shared server: ${placement.notJoined}`
  if (placement?.shared && placement.server) return `Studio uses the shared Fornax4j server, at ${placement.server}. Other apps on this computer use it too.`
  return 'Studio uses the shared Fornax4j server. Other apps on this computer use it too.'
}

/**
 * Whether `placement` is the one read for the newest change: neither unknown (undefined until a read answers, null when
 * it can't) nor still `before`, the one read before that change, which stands while the new read is under way.
 */
export const readNow = (placement: Placement | null | undefined, before: Placement | null | undefined): boolean =>
  placement != null && placement !== before

/** Whether the Server area shows: on the shared server, as Settings chose it. */
export const showsArea = (s: ServerChoiceState | null): s is ServerChoiceState =>
  !!s && s.by === 'settings' && s.engine === 'shared'

/**
 * Memory's Server area, in the desktop app while Settings → Server chooses Shared (fornax4j#1205 step 3): where the
 * shared server is, and Stop server, which asks first. The desktop app has the backend stop it (POST /api/server/stop,
 * which first holds the backend off it, so nothing Studio asks starts it again), and its state says what happened.
 * Stopped, it says so, with Start server, which joins it again, or starts it. It shows the desktop app's state, and
 * keeps none; whether the server is stopped is the backend's placement's, read as it opens and again on each change, and
 * both buttons wait until that read answers.
 */
export function SharedServerArea() {
  const native = typeof window !== 'undefined' ? window.studioNative : undefined
  const state = useServerChoice()
  const placement = usePlacement(state?.seq)
  // The placement shown when the newest change came, which stands until the read it started answers.
  const [read, setRead] = useState({ seq: state?.seq, before: placement })
  if (read.seq !== state?.seq) setRead({ seq: state?.seq, before: placement })
  const known = readNow(placement, read.before)
  const [asking, setAsking] = useState(false)
  const actions = useRef<HTMLDivElement>(null)
  // Focus goes back once the button can take it: the change over, and the placement read for it.
  const changesHere = useFocusBack((state?.busy ?? false) || !known, actions, 'button')
  if (!showsArea(state) || !native?.stopShared || !native.startShared) return null
  const { stopShared, startShared } = native

  const stop = () => {
    setAsking(false)
    changesHere()
    void stopShared()
  }
  const start = () => {
    changesHere()
    void startShared()
  }
  return (
    <SharedServerView actions={actions} state={state} placement={placement} known={known} asking={asking}
      onAsk={() => setAsking(true)} onCancel={() => setAsking(false)} onStop={stop} onStart={start} />
  )
}

/**
 * The Server area as the state and the placement say it: where the server is, Stop server or Start server (as the
 * placement says it is stopped; disabled while a change is under way, or until the placement is `known`), what was said,
 * and the question.
 */
export function SharedServerView({ actions, state, placement, known, asking, onAsk, onCancel, onStop, onStart }: {
  actions?: RefObject<HTMLDivElement | null>
  state: ServerChoiceState
  placement: Placement | null | undefined
  known: boolean
  asking: boolean
  onAsk(): void
  onCancel(): void
  onStop(): void
  onStart(): void
}) {
  return (
    <Section title="Server">
      <p className="desk-text-small">{serverWords(placement)}</p>
      <div ref={actions} className="studio-get-token-actions">
        {stoppedIn(placement)
          ? <Button size="small" disabled={state.busy || !known} onClick={onStart}>Start server</Button>
          : <Button size="small" intent="destructive" disabled={state.busy || !known} onClick={onAsk}>Stop server</Button>}
      </div>
      <span className="desk-text-small desk-text-muted" role="status">{state.message}</span>
      {asking && <Alert open destructive {...STOP_ASK} onCancel={onCancel} onConfirm={onStop} />}
    </Section>
  )
}
