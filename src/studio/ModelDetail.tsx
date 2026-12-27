'use client'

import { Button, Led, Toggle } from '@liberation-data/desk/react'
import type { ReactElement, ReactNode } from 'react'
import { AnatomySmall } from './Anatomy'
import { serverOnly } from './api'
import type { Model } from './api'
import type { ContextAction } from './ContextSheet'
import type { PinnedAsk } from './PinnedConfirm'
import { contextWords, offersContext } from './contextSizes'
import { bytes, seconds } from './format'
import { KIND_WORDS, groupKinds, groupName, groupPinned, groupSize } from './modelGroups'
import type { ModelGroup } from './modelGroups'
import { idleLine, loadReason } from './modelActions'
import type { ModelActions } from './modelActions'
import { ModelAboutPanel } from './ModelAbout'
import { listState, modelDetail, servedAs, sizeWords } from './modelList'
import { licenseName } from './parts'

/** What the detail does with a model: as the Models window's studio state gives them. */
export interface DetailActions {
  readonly load: (id: string) => void
  readonly unload: (id: string) => void
  readonly pin: (id: string, pinned: boolean) => void
  /** Ask for the context size first, for a Load or Pin of a model that takes one. */
  readonly size: (id: string, action: ContextAction) => void
  /** Ask the person first, before a pinned model is unloaded or unpinned (#97). */
  readonly ask: (id: string, what: PinnedAsk) => void
  /** Open the model's anatomy, its parts and pipeline, in a window of its own (#290). */
  readonly anatomy: (id: string, name: string) => void
}

/** The pin after a pinned model's name: a setting, not a state, so a mark and not a light. */
export function PinMark(): ReactElement {
  return (
    <span className="studio-pin" title="Pinned: kept loaded until it is unpinned or unloaded" role="img" aria-label="Pinned">
      <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
        <path d="M10.5 1.5l4 4-1.4 1.4-.9-.4-2.6 2.6.3 3-1.4 1.4-2.8-2.8-3.5 3.5-.7-.7 3.5-3.5-2.8-2.8 1.4-1.4 3 .3 2.6-2.6-.4-.9z" fill="currentColor" />
      </svg>
    </span>
  )
}

/**
 * A model's detail beside the list: what it is (engine, kinds, files or, on a server, who uses it and its reference,
 * licence, size, memory),
 * then each kind's state and its Load or Unload and pin, with room for what they say. The list says only a light, so
 * here the light has its words.
 */
export function ModelDetail({ group, server, can, pending, failures, underway = NONE, idle, act, children }: {
  group: ModelGroup
  server: string | null
  /** What the placement lets the window do with a model. */
  can: ModelActions
  pending: ReadonlySet<string>
  failures: ReadonlyMap<string, string>
  /** The models a server was still loading, unloading or pinning when Studio stopped waiting. */
  underway?: ReadonlySet<string>
  /** How long a load lasts on the server unpinned, where Pin is offered. */
  idle: string | null
  act: DetailActions
  /** What follows the kinds: the model's files on disk, in the Installed tab (#213). */
  children?: ReactNode
}) {
  const first = group.models[0]
  const resident = group.models.reduce((n, m) => n + (m.residentBytes ?? 0), 0)
  // One primary in the detail (#262): the first kind that can load now; its other kinds' Load is outlined.
  const primary = group.models.find(m => !m.loaded && !m.loading && !pending.has(m.id) && (can.held?.[m.kind] ?? loadReason(m, server)) === null)?.id
  return (
    <div className="studio-model-detail" aria-label={groupName(group)} role="region">
      <h3 className="studio-model-detail-title">
        {groupName(group)}{groupPinned(group) && <PinMark />}
        {group.models.some(m => m.stub) && <span className="studio-badge">stub</span>}
      </h3>
      <dl className="studio-facts">
        <Fact term="Kind">{groupKinds(group)}</Fact>
        <Fact term="Engine">{first.engine}</Fact>
        {server ? <ServedFacts m={first} /> : <Fact term="Files">{modelDetail({ ...first, download: undefined }, null)}</Fact>}
        {first.license && <Fact term="Licence"><span title={first.license}>{licenseName(first.license)}</span></Fact>}
        <Fact term="Size">{sizeWords(groupSize(group))}</Fact>
        {resident > 0 && <Fact term="Memory">{bytes(resident)}</Fact>}
      </dl>
      <AnatomySmall key={first.id} id={first.id} name={groupName(group)} onOpen={() => act.anatomy(first.id, groupName(group))} />
      <ModelAboutPanel key={group.key} id={group.models[0].id} />
      {group.models.map(m => (
        <KindRow key={m.id} m={m} several={group.models.length > 1} primary={m.id === primary} server={server} can={can} busy={pending.has(m.id)}
          failure={failures.get(m.id)} underway={underway.has(m.id)} act={act} />
      ))}
      {idle !== null && can.pin && <p className="desk-text-caption desk-text-muted">{idleLine(idle)}</p>}
      {children}
    </div>
  )
}

function Fact({ term, children }: { term: string; children: ReactNode }) {
  return <><dt className="desk-text-muted">{term}</dt><dd>{children}</dd></>
}

/**
 * On a server, what the title bar's address doesn't say (fornax-studio#236): that a kind no window here runs is there for
 * its other apps, and the reference the server serves it as where its title isn't it. Every model listed runs on the
 * server the title bar names, so the address isn't said again.
 */
function ServedFacts({ m }: { m: Model }) {
  const reference = servedAs(m).replace(/^ · /, '')
  return (
    <>
      {serverOnly(m.kind) && <Fact term="Used by">The server’s other apps</Fact>}
      {reference && <Fact term="Served as">{reference}</Fact>}
    </>
  )
}

/** One kind of the model: its light and words, its context, a failure, and Load or Unload and the pin. */
function KindRow({ m, several, primary, server, can, busy, failure, underway, act }: {
  m: Model
  several: boolean
  /** Its Load is the detail's one filled button. */
  primary: boolean
  server: string | null
  can: ModelActions
  busy: boolean
  failure: string | undefined
  underway: boolean
  act: DetailActions
}) {
  // held back where models run now (video on the shared server): listed, its Load off, and why said under it
  const held = can.held?.[m.kind] ?? null
  const s = listState(m, busy, server, held)
  const reason = held ?? loadReason(m, server)
  const context = m.loaded || m.loading ? contextWords(m) : null
  const download = m.download ? modelDetail(m, server) : null
  const sizes = offersContext(m)
  const loadButton = m.loaded
    ? <Button size="small" intent="destructive" disabled={m.inUse || busy} onClick={() => (m.pinned ? act.ask(m.id, 'unload') : act.unload(m.id))}>Unload</Button>
    : <Button size="small" intent={primary ? 'default' : undefined} disabled={reason !== null || m.loading || busy}
      onClick={() => (sizes ? act.size(m.id, 'load') : act.load(m.id))}>{sizes ? 'Load…' : 'Load'}</Button>
  // a loaded model is pinned with the context it has; one not loaded asks which, as Load does
  // a pinned model is unpinned, or unloaded, only once the person has said so (#97)
  const pinOn = (on: boolean) => (!on ? act.ask(m.id, 'unpin') : !m.loaded && sizes ? act.size(m.id, 'pin') : act.pin(m.id, true))
  const pinHeld = !m.pinned && (reason !== null || m.loading)
  return (
    <section className="studio-model-kind" aria-label={several ? KIND_WORDS[m.kind] : undefined}>
      {several && <h4 className="studio-model-kind-title">{KIND_WORDS[m.kind]}</h4>}
      <p className="studio-state"><Led color={s.color} />{s.words}{context && <span className="desk-text-muted"> · {context}</span>}
        {m.loaded && m.loadSeconds != null && <span className="desk-text-muted"> · loaded in {seconds(m.loadSeconds)}</span>}</p>
      {download && <p className={`desk-text-caption ${m.download?.state === 'failed' ? 'studio-failure' : 'desk-text-muted'}`}>{download}</p>}
      {failure && <p className="desk-text-caption studio-failure" role="alert">{failure}</p>}
      {underway && !failure && <p className="desk-text-caption desk-text-muted" role="status">{underwayWords(server)}</p>}
      {can.load && (
        <div className="studio-model-kind-actions">
          {reason !== null && !m.loaded ? <span title={reason}>{loadButton}</span> : loadButton}
          {can.pin && <Toggle label="Pinned" checked={m.pinned === true} disabled={busy || pinHeld} onChange={pinOn}
            description={!m.pinned && !m.loaded && sizes ? 'Asks for a context size, then loads it' : undefined} />}
        </div>
      )}
      {can.load && reason !== null && !m.loaded && <p className="desk-text-caption desk-text-muted">{reason}</p>}
      {can.load && heldWords(m, reason, can.pin) && <p className="desk-text-caption desk-text-muted">{heldWords(m, reason, can.pin)}</p>}
    </section>
  )
}

const NONE: ReadonlySet<string> = new Set()

/** What a row says of an action the server was still doing when Studio stopped waiting for it. */
export const underwayWords = (server: string | null): string =>
  `Still under way on ${server ?? 'the server'}: Studio stopped waiting, and this shows how it ends once it has.`

/**
 * Why Unload or Pin is held back where the Load reason doesn't say: a model in use can't be unloaded, and one loading
 * can't be pinned until it has loaded (where Pin is offered, `pin`). Null when neither is held, or the Load reason
 * already says why.
 */
export function heldWords(m: Pick<Model, 'loaded' | 'loading' | 'inUse' | 'pinned'>, reason: string | null, pin = true): string | null {
  if (m.loaded && m.inUse) return 'In use, so it can\'t be unloaded until that finishes.'
  if (pin && m.loading && !m.pinned && reason === null) return 'It can be pinned once it has loaded.'
  return null
}
