'use client'

import { Alert, Button, Section } from '@liberation-data/desk/react'
import { useRef, useState } from 'react'
import type { RefObject } from 'react'
import type { Placement } from './api'
import { useFocusBack, useServerChoice } from './ServerChoice'
import type { ServerChoiceState } from './ServerChoice'
import { usePlacement } from './usePlacement'

/** The confirmation before Stop server, in the words decided on fornax4j#1205. Cancel is the default. */
export const STOP_ASK = {
  title: 'Stop the shared server?',
  message: 'Other apps using it lose their models too.',
  confirmLabel: 'Stop server',
  cancelLabel: 'Cancel',
}

/** What the Server area says of the shared server: stopped, or joined, or why it couldn't be joined. */
export function serverWords(s: ServerChoiceState, placement: Placement | null | undefined): string {
  if (s.stopped) return 'The shared server is stopped. Studio won’t start it again until you start it here.'
  if (placement?.shared && placement.notJoined) return `Studio couldn’t join the shared server: ${placement.notJoined}`
  if (placement?.shared && placement.server) return `Studio uses the shared Fornax4j server, at ${placement.server}. Other apps on this computer use it too.`
  return 'Studio uses the shared Fornax4j server. Other apps on this computer use it too.'
}

/** Whether the Server area shows: on the shared server, as Settings chose it. */
export const showsArea = (s: ServerChoiceState | null): s is ServerChoiceState =>
  !!s && s.by === 'settings' && s.engine === 'shared'

/**
 * Memory's Server area, in the desktop app while Settings → Server chooses Shared (fornax4j#1205 step 3): where the
 * shared server is, and Stop server, which asks first. The desktop app has the backend stop it (POST /api/server/stop,
 * which first holds the backend off it, so nothing Studio asks starts it again), and its state says what happened.
 * Stopped, it says so, with Start server, which joins it again, or starts it. It shows the desktop app's state, and
 * keeps none.
 */
export function SharedServerArea() {
  const native = typeof window !== 'undefined' ? window.studioNative : undefined
  const state = useServerChoice()
  const placement = usePlacement(state?.seq)
  const [asking, setAsking] = useState(false)
  const actions = useRef<HTMLDivElement>(null)
  const changesHere = useFocusBack(state?.busy ?? false, actions, 'button')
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
    <SharedServerView actions={actions} state={state} placement={placement} asking={asking}
      onAsk={() => setAsking(true)} onCancel={() => setAsking(false)} onStop={stop} onStart={start} />
  )
}

/** The Server area as the state says it: where the server is, Stop server or Start server, what was said, and the question. */
export function SharedServerView({ actions, state, placement, asking, onAsk, onCancel, onStop, onStart }: {
  actions?: RefObject<HTMLDivElement | null>
  state: ServerChoiceState
  placement: Placement | null | undefined
  asking: boolean
  onAsk(): void
  onCancel(): void
  onStop(): void
  onStart(): void
}) {
  return (
    <Section title="Server">
      <p className="desk-text-small">{serverWords(state, placement)}</p>
      <div ref={actions} className="studio-get-token-actions">
        {state.stopped
          ? <Button size="small" disabled={state.busy} onClick={onStart}>Start server</Button>
          : <Button size="small" intent="destructive" disabled={state.busy} onClick={onAsk}>Stop server</Button>}
      </div>
      <span className="desk-text-small desk-text-muted" role="status">{state.message}</span>
      {asking && <Alert open destructive {...STOP_ASK} onCancel={onCancel} onConfirm={onStop} />}
    </Section>
  )
}
