'use client'

import { Led, PopUpButton } from '@liberation-data/desk/react'
import { useId, useRef, useState } from 'react'
import type { ReactNode, TextareaHTMLAttributes } from 'react'
import type { Kind, Model, PickedKind } from './api'
import { timeLeft } from './downloads'
import { bytes, seconds } from './format'
import { NOT_AVAILABLE_NOW, pickerEmpty, sizeWords, unavailableWords } from './modelList'
import { useStudio } from './state'
import { featureUse, useChangePlacement } from './usePlacement'
import { heldReason, VIDEO_NEEDS_PRIVATE } from './modelActions'
import { useServerChoice } from './ServerChoice'
import { isHosted } from './hosted'
import { transcriptionTraits } from './transcription'

/**
 * The model a window uses, chosen from those of its kind in the cache: the loaded ones first, lit green (amber while
 * loading), then the rest in their order; one not downloaded in full is listed, dimmed. The chosen model's light is on
 * the button, and beside it its state in words: loaded, loading, or that it loads when the window next asks it for
 * something. Where models run now holds the kind back (`held`, the window's useServerMode's: video on the shared
 * server), its models are still listed, each unavailable, saying why, and none is chosen: the button says they aren't
 * available now, with no state beside it.
 */
export function ModelPicker({ kind, disabled, held = null }: { kind: PickedKind; disabled?: boolean; held?: string | null }) {
  const { status, chosen, choose, pending } = useStudio()
  const models = pickerOrder((status?.models ?? []).filter(m => m.kind === kind), pending)
  const current = held === null ? chosen(kind) : null
  return (
    <div className="studio-picker" data-held={held !== null || undefined}>
      <PopUpButton
        label="Model"
        labelHidden
        size="small"
        disabled={disabled || models.length === 0}
        placeholder={held !== null && models.length > 0 ? NOT_AVAILABLE_NOW : pickerEmpty(status)}
        value={current?.id ?? null}
        onChange={id => choose(kind, id)}
        options={pickerOptions(models, pending, held)}
      />
      {current && <ChosenState model={current} pending={pending.has(current.id)} kind={kind} />}
    </div>
  )
}

/**
 * The picker's options: each model with its light and its detail, or, where it can't be chosen, why: one not downloaded
 * in full, or every one while where models run now holds the kind back (`held`).
 */
export function pickerOptions(models: readonly Model[], pending: ReadonlySet<string>, held: string | null = null) {
  return models.map(m => {
    const light = LIGHT[modelState(m, pending.has(m.id))]
    return {
      value: m.id,
      label: m.name,
      description: !m.available ? unavailableWords(m) : held ?? pickerDetail(m, pending.has(m.id)),
      icon: light && <Led color={light} />,
      disabled: !m.available || held !== null,
    }
  })
}

/** Where a model stands, for the picker: in memory, on its way, or only on disk. */
export type ModelState = 'loaded' | 'loading' | 'unloaded'

/** The light each state has in the picker: none for a model only on disk. */
const LIGHT: Record<ModelState, 'green' | 'amber' | null> = { loaded: 'green', loading: 'amber', unloaded: null }

/** A model's state, as the Models window reads it: one asked to load (`pending`) is loading until it is loaded. */
export function modelState(m: Pick<Model, 'loaded' | 'loading'>, pending = false): ModelState {
  if (m.loading || (pending && !m.loaded)) return 'loading'
  return m.loaded ? 'loaded' : 'unloaded'
}

/** The picker's models: the loaded ones, then those loading, then the rest, each group in the order it came. */
export function pickerOrder<M extends Pick<Model, 'id' | 'loaded' | 'loading'>>(models: readonly M[], pending: ReadonlySet<string> = new Set()): M[] {
  const rank: Record<ModelState, number> = { loaded: 0, loading: 1, unloaded: 2 }
  return models.map((m, i) => ({ m, i, r: rank[modelState(m, pending.has(m.id))] }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map(({ m }) => m)
}

/** How long a load took last time, as an estimate: "about 8 s". Null when it hasn't been timed. */
export const loadEstimate = (loadSeconds: number | null): string | null => (loadSeconds == null ? null : `about ${timeLeft(loadSeconds)}`)

/** What the window asks a model for, to say when it loads: "it loads with your next message". */
const ASKED_FOR: Record<PickedKind, string> = {
  chat: 'message', image: 'image', song: 'track', video: 'clip', vision: 'look', transcription: 'transcript',
}

/** The chosen model's state, said beside the picker: "Loaded", "Loading… (about 8 s)", or when it will load. */
export function chosenWords(m: Pick<Model, 'loaded' | 'loading' | 'loadSeconds'>, kind: PickedKind, pending = false): string {
  const estimate = loadEstimate(m.loadSeconds)
  switch (modelState(m, pending)) {
    case 'loaded': return 'Loaded'
    case 'loading': return estimate ? `Loading… (${estimate})` : 'Loading…'
    case 'unloaded': return `Not loaded: it loads with your next ${ASKED_FOR[kind]}${estimate ? `, ${estimate}` : ''}`
  }
}

/**
 * The chosen model's state in words, read out as it changes. Its light is the option's icon, which the picker draws on
 * its button, just before these words.
 */
function ChosenState({ model, pending, kind }: { model: Model; pending: boolean; kind: PickedKind }) {
  return <span className="studio-picker-state desk-text-small" role="status">{chosenWords(model, kind, pending)}</span>
}

/**
 * What the model picker says under a model's name: its size, then whether it is loaded or loading, or that it loads
 * when used and about how long that took last time; then whether it is a stub, licensed, fast or text only.
 */
export function pickerDetail(m: Pick<Model, 'kind' | 'sizeBytes' | 'loaded' | 'loading' | 'loadSeconds' | 'stub' | 'license' | 'defaults'>, pending = false): string {
  const traits = transcriptionTraits(m)
  const estimate = loadEstimate(m.loadSeconds)
  const state = { loaded: 'loaded', loading: 'loading…', unloaded: `loads when used${estimate ? `, ${estimate}` : ''}` }[modelState(m, pending)]
  return `${sizeWords(m.sizeBytes)} · ${state}${m.stub ? ' · stub' : ''}${m.license ? ` · ${licenseName(m.license)}` : ''}${traits ? ` · ${traits}` : ''}`
}

/** The license's name, before what it says of it: "CC BY-NC 4.0". */
export function licenseName(license: string): string {
  return license.split(':')[0]?.trim() ?? license
}

/** Said under the model picker when the chosen model's weights limit what may be done with what they make. */
export function LicenseNote({ model }: { model: Model | null }) {
  if (!model?.license) return null
  return (
    <p className="studio-license desk-text-small" role="note">
      Check each model&apos;s license before you use what it makes. {model.name}&apos;s weights are {model.license}.
    </p>
  )
}

/** A multi-line field, drawn as the desk draws its text fields; `helpLive` announces a help that says how something went. */
export function TextArea({ label, help, helpLive, ...rest }: { label: string; help?: string; helpLive?: boolean } & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const id = useId()
  return (
    <div className="desk-field">
      <label htmlFor={id} className="desk-label">{label}</label>
      <textarea id={id} className="desk-input studio-textarea" aria-describedby={help ? `${id}-help` : undefined} {...rest} />
      {help && <span id={`${id}-help`} className="desk-help" role={helpLive ? 'status' : undefined}>{help}</span>}
    </div>
  )
}

/** Figures in a row: what each is, then the figure. */
export function Figures({ items }: { items: readonly (readonly [string, string])[] }) {
  return (
    <dl className="studio-figures">
      {items.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** Said in front of a window whose kind of work the backend answers with a stub: what is shown is not a model's. */
export function StubNotice({ kind }: { kind: PickedKind }) {
  const { status } = useStudio()
  if (!status?.stubs.includes(kind)) return null
  return (
    <p className="studio-stub" role="note">
      <strong>Stub backend.</strong> {kind === 'image' ? 'Images' : kind === 'song' ? 'Songs' : kind === 'video' ? 'Videos' : kind === 'vision' ? 'Answers' : kind === 'transcription' ? 'Transcripts' : 'Replies'} here are placeholders
      made without loading the model (FORNAX_STUDIO_STUB={status.stubs.join(',')}). The request is the real one.
    </p>
  )
}

/** The work each window does, as its server-mode notice says it: the features /api/placement may name unsupported. */
const RUNS: Record<ServerModeFeature, string> = { image: 'images', song: 'songs', video: 'videos', transcription: 'transcripts' }

/** A window's feature that Studio may not run on a server yet (fornax4j#417), by the key /api/placement names it with. */
export type ServerModeFeature = 'image' | 'song' | 'video' | 'transcription'

/**
 * What a window says when the placement has its feature unsupported with a server: the server may list and load its models,
 * for its other apps, but Studio doesn't run the work there yet, and never runs it on this computer instead. On the
 * shared server, video says to switch to Private (modelActions' VIDEO_NEEDS_PRIVATE, until fornax4j#1206).
 */
export function serverModeWords(feature: ServerModeFeature, server: string | null, shared = false): string {
  if (feature === 'video' && shared) return VIDEO_NEEDS_PRIVATE
  return `Studio doesn’t make ${RUNS[feature]} on ${server ?? 'a server'} yet. In Models, you can still load and pin its models there for the server’s other apps.`
}

/** Whether a window's feature is unsupported with the server the placement names, or off there, and that server. */
export interface ServerMode {
  unsupported: boolean
  /**
   * Whether the server turns the window's feature off (video on a server with no ffmpeg, fornax4j#1206): the window
   * runs nothing, and says why ({@link held}). Only video's: no other window's feature is ever off.
   */
  off: boolean
  server: string | null
  /** Whether that server is the shared one Settings → Server chose (Shared); never hosted, where Settings has no such choice. */
  shared: boolean
  /** Why the window's models can't run now, for its picker (modelActions' heldReason), or null where they can. */
  held: string | null
  /** The server the window's work runs on, where the placement runs it there (fornax-studio#143); null where it runs here. */
  on: string | null
}

/**
 * Whether `feature` is unsupported with the server the placement names (the window then runs nothing), or runs there.
 * The placement is read as the window opens and again on each change of the desktop app's server choice (its `seq`),
 * so a switch to Shared or back to Private shows at once; a read that can't be made (the backend starting again) is
 * made again until one answers.
 */
export function useServerMode(feature: ServerModeFeature): ServerMode {
  const { placement } = useChangePlacement(useServerChoice()?.seq)
  const use = featureUse(placement, feature)
  const server = placement?.server ?? null
  const hosted = isHosted()
  return {
    unsupported: use === 'unsupported', off: feature === 'video' && use === 'off' && placement?.placement === 'server',
    server, shared: placement?.shared === true && !hosted, held: heldReason(placement, feature, hosted),
    on: use === 'server' ? server ?? 'the server' : null,
  }
}

/** Where a run's done says it ran, as a figure: the server's address, or nothing for this computer (or an older backend). */
export const ranOnFigure = (ranOn: string | null | undefined): (readonly [string, string])[] =>
  ranOn && ranOn !== 'this computer' ? [['On', ranOn] as const] : []

/**
 * Said in front of a window whose feature the placement has unsupported with a server, or that the server turns off
 * (the window's useServerMode): for off, why, as the picker says it (modelActions' heldReason).
 */
export function ServerModeNotice({ feature, mode: { unsupported, off, server, shared, held } }: { feature: ServerModeFeature; mode: ServerMode }) {
  if (off && held) return <p className="studio-stub" role="note"><strong>Video is off.</strong> {held}</p>
  if (!unsupported) return null
  return <p className="studio-stub" role="note"><strong>Not supported in server mode yet.</strong> {serverModeWords(feature, server, shared)}</p>
}

/** What a load said while a request waited for it. */
export function loadNote(state: { loading: boolean; loadSeconds: number | null; sizeBytes?: number }): string | null {
  if (state.loading) return `Loading the model${state.sizeBytes ? ` (${bytes(state.sizeBytes)})` : ''}…`
  if (state.loadSeconds != null) return `Loaded in ${seconds(state.loadSeconds)}`
  return null
}

/**
 * A place to drop PNGs or JPEGs on, or to click (or press Enter or Space on) to choose some: the files go to `onFiles`,
 * all of them, whatever their type, for the window to sort. Nothing is taken while `busy`.
 */
export function DropZone({ label, busy, multiple, className, onFiles, children }: {
  label: string
  busy: boolean
  multiple?: boolean
  className?: string
  onFiles: (files: File[]) => void
  children?: ReactNode
}) {
  const picker = useRef<HTMLInputElement | null>(null)
  const [dragging, setDragging] = useState(false)
  return (
    <>
      <div
        className={className ? `studio-inspect-drop ${className}` : 'studio-inspect-drop'}
        data-dragging={dragging || undefined}
        role="button"
        tabIndex={0}
        aria-label={label}
        aria-disabled={busy || undefined}
        onClick={() => !busy && picker.current?.click()}
        onKeyDown={e => { if ((e.key === 'Enter' || e.key === ' ') && !busy) { e.preventDefault(); picker.current?.click() } }}
        onDragEnter={e => { e.preventDefault(); setDragging(true) }}
        onDragOver={e => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy' }}
        onDragLeave={() => setDragging(false)}
        onDrop={e => { e.preventDefault(); setDragging(false); if (!busy) onFiles([...e.dataTransfer.files]) }}
      >
        {children}
      </div>
      <input ref={picker} type="file" accept="image/png,image/jpeg" multiple={multiple} hidden
        onChange={e => { onFiles([...(e.target.files ?? [])]); e.target.value = '' }} />
    </>
  )
}
