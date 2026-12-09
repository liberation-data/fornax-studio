'use client'

import { Button, Led, Pane, PaneHeader, Section, SegmentedControl, Table, TextField, useCommand } from '@liberation-data/desk/react'
import type { Column } from '@liberation-data/desk/react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import type { Model, Placement, Status } from './api'
import { contextWords, offersContext } from './contextSizes'
import { ContextSheet } from './ContextSheet'
import type { ContextAction } from './ContextSheet'
import { seconds } from './format'
import { GetModels } from './GetModels'
import type { AddAsk } from './GetModels'
import { isHosted } from './hosted'
import { idleLine, idleSpan, loadReason, modelActions } from './modelActions'
import type { ModelActions } from './modelActions'
import { getModelsIn, localDownloads } from './modelDownloads'
import { listedAt, listedFailure, listedOn, listState, modelDetail, readyOnServer, sizeWords } from './modelList'
import type { GetModelsMode } from './modelDownloads'
import { ALL, UNKNOWN_KIND, emptyIn, inSegment, segmentAccessibleLabel, segmentIn, segmentLabel, segmentOnTyping, segmentsShown } from './modelKinds'
import type { Segment } from './modelKinds'
import { cachedSearchable, clearOnEscape, matching, noneMatch, resultWords, searchWords, settling } from './modelSearch'
import type { Searchable } from './modelSearch'
import { parseModel } from './modelReference'
import { licenseName } from './parts'
import { useStudio } from './state'
import { usePlacement } from './usePlacement'

/** The command Ctrl+F (⌘F on a Mac) performs: in the Models window, to its search (App binds the key). */
export const FIND_MODELS = 'studio.models.find'

/** What Get models offers while it is off: nothing, one array so what is worked out from it isn't worked out again. */
const NOTHING_OFFERED: readonly Searchable[] = []

const KIND = {
  chat: 'Chat', image: 'Image', song: 'Song', video: 'Video', vision: 'Vision', transcription: 'Transcription', embedding: 'Embedding',
  speech: 'Speech', stems: 'Stems', rerank: 'Rerank',
} as const

/**
 * The models Fornax can run from the Hugging Face cache, which are loaded, and the ones to get. Memory is a window of its own.
 * One filter row narrows both lists: a segment per kind there is a model of, and Tools when one calls tools (modelKinds), and a search across every kind
 * that counts its matches in each; it lasts while the window is open and is not kept.
 *
 * With a server, the list is the server's and its models are loaded, unloaded and pinned there, when the server takes those
 * requests (modelActions), hosted too: a host's Studio is where the person gets models for the host's server and loads
 * them. Getting models is where models run (getModelsIn): with a server, to its disk when it downloads on request; else a
 * line says the server manages them.
 */
export interface ModelsProps {
  /** Whether Studio runs in a Desk host: then nothing is offered until the placement says what the host's server takes. */
  readonly hosted?: boolean
}

export function Models({ hosted = isHosted() }: ModelsProps) {
  const [query, setQuery] = useState('')
  const [segment, setSegment] = useState<Segment>(ALL)
  return <ModelLists query={query} onQuery={setQuery} segment={segment} onSegment={setSegment} hosted={hosted} />
}

/**
 * The Models window with its search and segment as given: `onQuery` is told what is typed, and '' to clear it; `onSegment`
 * the segment chosen, All as a search starts, and All as "Add any model…" adds one the segment would hide.
 */
export function ModelLists({ query, onQuery, segment: chosen = ALL, onSegment = () => {}, hosted = false, getModels, actions: givenActions }: {
  query: string
  onQuery: (query: string) => void
  segment?: Segment
  onSegment?: (segment: Segment) => void
  /** Get models as given (a test's), else as the backend's placement says. */
  getModels?: GetModelsMode | null
  /** The actions as given (a test's), else as the backend's placement says. */
  actions?: ModelActions
} & ModelsProps) {
  const { status, problem, refresh, load, unload, pin, pending, failures, largerContext, askLargerContext } = useStudio()
  // A Load or Pin of a model that takes a context size asks which first; any other loads or pins at once.
  // Held by id: the sheet is drawn with the model as the list has it now, and goes when it is loaded, loading or gone.
  const [sizing, setSizing] = useState<{ id: string; action: ContextAction; above?: number | null } | null>(null)
  const sizingModel = stillSizing(sizing?.id ?? null, status?.models ?? [])
  useEffect(() => {
    if (sizing && !sizingModel) setSizing(null)
  }, [sizing, sizingModel])
  // A larger context asked for from the chat: the picker opens once the model is unloaded, and the ask is dropped
  // where it can't be (the unload failed, or the model is gone or takes no size).
  useEffect(() => {
    if (!largerContext || !status) return
    const next = largerContextStep(largerContext.id, status.models, failures)
    if (next === 'wait') return
    if (next === 'open') setSizing({ id: largerContext.id, action: largerContext.pinned ? 'pin' : 'load', above: largerContext.above })
    askLargerContext(null)
  }, [largerContext, status, failures, askLargerContext])
  // With a server, the list is the server's models, not this computer's cache (the backend's ModelListing); one set in
  // Settings that can't be used has no address to show, but is still not this computer's cache.
  const server = listedOn(status)
  // Read again when the polled status lists another place, so Get models follows a switch made while it is open.
  const placement = usePlacement(server)
  // Memoized: a server's downloads are a new object each time, and Get models reads the catalogue again when they change.
  const placed = useMemo(() => getModelsWhile(placement, hosted), [placement, hosted])
  const mode = getModels === undefined ? placed : getModels
  // Get models is on: what "Add any model…" adds is downloaded where models run.
  const canAdd = mode != null && 'on' in mode
  const placedActions = useMemo(() => modelActions(placement, hosted, server), [placement, hosted, server])
  const actions = givenActions ?? placedActions
  // How long a load lasts on the server, unpinned: said where Pin is offered, as that is what keeps one loaded.
  const idle = actions.pin ? idleSpan(placement) : null
  // With Get models off, or not known yet, there is nothing to get, so none of the matches can be.
  const [gettable, setOffered] = useState<readonly Searchable[] | null>(null)
  const getting = mode != null && 'on' in mode
  const offered = getting ? gettable : NOTHING_OFFERED
  const searching = searchWords(query).length > 0
  // The search spans every kind: the counts and what is said are of every match, and the segment narrows what is listed.
  const offeredMatches = useMemo(() => offered && matching(offered, query, s => s), [offered, query])
  const offeredCount = offeredMatches?.length ?? null
  const cachedMatches = useMemo(() => matching(status?.models ?? [], query, cachedSearchable), [status, query])
  const cachedCount = status ? cachedMatches.length : null
  const shown = useMemo(() => segmentsShown(
    [...(status?.models ?? []), ...(offered ?? [])],
    searching ? [...cachedMatches, ...(offeredMatches ?? [])] : null,
  ), [status, offered, searching, cachedMatches, offeredMatches])
  const segment = segmentIn(chosen, shown)
  const cachedOfKind = status?.models.filter(m => inSegment(segment, m)).length ?? 0
  const cached = useMemo(() => cachedMatches.filter(m => inSegment(segment, m)), [cachedMatches, segment])
  // A model added by reference is in the cache when Chat's model for its first file is (the backend's chat:repo/path);
  // with a server, when the server lists the reference, ready (<kind>:<reference>, chat: where the kind isn't known).
  const ids = useMemo(() => new Set(status?.models.map(m => m.id)), [status])
  const inCache = useMemo(() => (repo: string, path: string) => ids.has(`chat:${repo}/${path}`), [ids])
  // What the status lists counts for Get models only where it downloads to (fornax-studio#93).
  const downloadsTo = mode != null && 'on' in mode ? mode.on.server : null
  const there = useMemo(() => listedAt(status, downloadsTo), [status, downloadsTo])
  const onServer = useMemo(() => readyOnServer(there), [there])
  const failedOnServer = useMemo(() => listedFailure(there), [there])
  const nothing = searching && offeredCount === 0 && cachedCount === 0
  const announced = useSettled(resultWords(query, offeredCount, cachedCount))
  // Clearing by the button removes the button, so focus goes back to the field rather than to nowhere.
  const input = useRef<HTMLInputElement>(null)
  // "Add any model…", beside the search and where it matches nothing: each press opens Get models' sheet, with the
  // search when it is a reference (so it is looked up at once), else empty.
  const addButton = useRef<HTMLButtonElement>(null)
  const [addAsk, setAddAsk] = useState<AddAsk | null>(null)
  const askToAdd = (text: string) => setAddAsk(a => ({ text, n: (a?.n ?? 0) + 1 }))
  const clear = () => {
    onQuery('')
    input.current?.focus()
  }
  const type = (next: string) => {
    onSegment(segmentOnTyping(query, next, segment))
    onQuery(next)
  }
  useCommand(FIND_MODELS, () => {
    input.current?.focus()
    input.current?.select()
  })

  const columns = useMemo(() => {
    const all: Column<Model>[] = [
    {
      key: 'state', header: 'State', width: '8rem',
      render: m => {
        const s = listState(m, pending.has(m.id), server)
        return <span className="studio-state"><Led color={s.color} />{s.words}</span>
      },
    },
    {
      key: 'name', header: 'Model', width: '45%',
      render: m => {
        const failed = failures.get(m.id)
        return (
          <div className="studio-model-name">
            <span>{m.name}{m.stub && <span className="studio-badge">stub</span>}{m.pinned && <span className="studio-badge">pinned</span>}{m.license && <span className="studio-badge" title={m.license}>{licenseName(m.license)}</span>}</span>
            <span className={`desk-text-caption ${failed || m.download?.state === 'failed' ? 'studio-failure' : 'desk-text-muted'}`} role={failed ? 'alert' : undefined}>{failed ?? detailWithContext(m, server)}</span>
          </div>
        )
      },
    },
    {
      key: 'engine', header: 'Engine', width: '8.5rem',
      render: m => (
        <div className="studio-model-name">
          <span>{m.engine}</span>
          <span className="desk-text-caption desk-text-muted">{KIND[m.kind]}</span>
        </div>
      ),
    },
    { key: 'sizeBytes', header: 'Size', numeric: true, width: '5.5rem', render: m => sizeWords(m.sizeBytes) },
    { key: 'loadSeconds', header: 'Load', numeric: true, width: '5rem', render: m => (m.loadSeconds == null ? '—' : seconds(m.loadSeconds)) },
    {
      key: 'action', header: <span className="studio-sr">Action</span>, width: actions.pin ? '10.5rem' : '6rem', align: 'end',
      render: m => {
        const reason = loadReason(m, server)
        const busy = pending.has(m.id)
        const loadButton = m.loaded
          ? <Button size="small" disabled={m.inUse || busy} onClick={() => void unload(m.id)}>Unload</Button>
          : <Button size="small" disabled={reason !== null || m.loading || busy}
            onClick={() => (offersContext(m) ? setSizing({ id: m.id, action: 'load' }) : void load(m.id))}>{offersContext(m) ? 'Load…' : 'Load'}</Button>
        const pinButton = m.pinned
          ? <Button size="small" intent="quiet" disabled={busy} onClick={() => void pin(m.id, false)}>Unpin</Button>
          // a loaded model is pinned with the context it has; one not loaded asks which, as Load does
          : <Button size="small" intent="quiet" disabled={reason !== null || m.loading || busy}
            onClick={() => (!m.loaded && offersContext(m) ? setSizing({ id: m.id, action: 'pin' }) : void pin(m.id, true))}>{!m.loaded && offersContext(m) ? 'Pin…' : 'Pin'}</Button>
        // The reason is the buttons' title, so a disabled one says why; an unload or unpin doesn't wait on it.
        // The reason is also said to a screen reader, as a disabled button takes no focus and a title isn't read out.
        const titled = (button: ReactElement, held: boolean) => (held && reason !== null ? <span title={reason}>{button}</span> : button)
        return (
          <span className="studio-model-actions">
            {titled(loadButton, !m.loaded)}
            {actions.pin && titled(pinButton, !m.pinned)}
            {reason !== null && !m.loaded && <span className="studio-sr">{reason}</span>}
          </span>
        )
      },
    },
    ]
    return actions.load ? all : all.filter(column => column.key !== 'action')
  }, [load, unload, pin, pending, failures, actions, server])

  return (
    <Pane
      label="Models"
      header={<PaneHeader title="Models" actions={<Button size="small" intent="quiet" onClick={refresh}>Refresh</Button>} />}
      footer={status && <p className="studio-footnote desk-text-caption desk-text-muted">{server ? `Models on ${server}` : `Hugging Face cache: ${status.cacheRoot ?? ''}`}</p>}
    >
      <div className="studio-models">
        {problem && <p className="studio-failure">Fornax&apos;s backend is not answering: {problem}</p>}
        {!problem && status?.problem && <p className="studio-failure">Studio couldn&apos;t list the server&apos;s models: {status.problem}</p>}
        <div className="studio-models-filter">
          {shown.length > 1 && (
            <div className="studio-models-kinds">
              <SegmentedControl
                label="Models by kind"
                options={shown.map(s => ({ value: s.value, label: segmentLabel(s), accessibleLabel: segmentAccessibleLabel(s) }))}
                value={segment}
                onChange={onSegment}
              />
            </div>
          )}
          <div className="studio-models-search">
            <TextField
              ref={input}
              label="Search models"
              labelHidden
              type="search"
              placeholder="Name, engine, kind, repo or licence"
              autoComplete="off"
              spellCheck={false}
              value={query}
              onChange={e => type(e.target.value)}
              onKeyDown={e => clearOnEscape(e, query, clear)}
            />
            {canAdd && <Button ref={addButton} size="small" onClick={() => askToAdd('')}>Add any model…</Button>}
          </div>
        </div>
        <p className="studio-sr" role="status">{announced}</p>
        {nothing && <NoMatches query={query} onClear={clear} onAdd={canAdd ? () => askToAdd(referenceIn(query)) : undefined} />}
        {actions.note && <p className="studio-get-off desk-text-small desk-text-muted">{actions.note}</p>}
        {mode && ('on' in mode
          // keyed by where it downloads to: its own pulls' failures and progress are of that place, not the next
          ? <GetModels key={mode.on.server ?? ''} onGot={refresh} query={query} segment={segment} onOffered={setOffered} downloads={mode.on} inCache={inCache} onServer={onServer}
            failedOnServer={failedOnServer} onAdded={kind => { if (!inSegment(segment, { kind: kind ?? UNKNOWN_KIND })) onSegment(ALL) }}
            addAsk={addAsk} addButton={addButton} />
          : mode.off && <p className="studio-get-off desk-text-small desk-text-muted">{mode.off}</p>)}
        <Section title={server ? `On ${server}` : 'In the cache'}>
          <Table
            label={server ? `Models on ${server}` : 'Models in the cache'}
            rows={cached}
            columns={columns}
            rowId={m => m.id}
            empty={emptyIn(status?.models.length ?? 0, cachedOfKind, listEmpty(status, getting), segment)}
          />
          {idle && <p className="desk-text-caption desk-text-muted">{idleLine(idle)}</p>}
        </Section>
      </div>
      {sizing && sizingModel && (
        <ContextSheet
          model={sizingModel}
          action={sizing.action}
          above={sizing.above}
          idle={idle}
          onServer={placement?.placement === 'server'}
          onCancel={() => setSizing(null)}
          onChoose={n => {
            setSizing(null)
            void sized(sizing.action, sizingModel.id, n, { load, pin })
          }}
        />
      )}
    </Pane>
  )
}

/** What the size chosen in the picker does: loads the model with it, or pins it, loading it with it. */
export function sized(action: ContextAction, id: string, contextLength: number,
  { load, pin }: { load: (id: string, contextLength?: number) => Promise<void>; pin: (id: string, pinned: boolean, contextLength?: number) => Promise<void> }) {
  return action === 'pin' ? pin(id, true, contextLength) : load(id, contextLength)
}

/**
 * The model the size picker is open for, as the list has it now; null once it is loaded or loading (from Chat, Memory
 * or another window), no longer offers a size, or is gone, so a stale sheet doesn't load or pin it again.
 */
export function stillSizing(id: string | null, models: readonly Model[]): Model | null {
  const m = id === null ? undefined : models.find(x => x.id === id)
  return m && !m.loaded && !m.loading && offersContext(m) ? m : null
}

/**
 * What to do with a larger context asked for: open the picker once the model is one it can be drawn for (unloaded, and
 * taking a size), wait while it is still loaded or loading, and drop the ask where the unload failed or the model is gone.
 */
export function largerContextStep(id: string, models: readonly Model[], failures: ReadonlyMap<string, string>): 'open' | 'wait' | 'drop' {
  const m = models.find(x => x.id === id)
  if (!m || failures.has(id) || !offersContext(m)) return 'drop'
  return stillSizing(id, models) ? 'open' : 'wait'
}

/** A model's line under its name, with the context it has while it is loaded or loading: "On … · Context 32K of 40K". */
export function detailWithContext(m: Model, server: string | null): string {
  const detail = modelDetail(m, server)
  const context = m.loaded || m.loading ? contextWords(m) : null
  return context ? `${detail} · ${context}` : detail
}

/** What the list says when it has no models: what is read, and where; with Get models on, to get one above. */
export function listEmpty(status: Pick<Status, 'server' | 'cacheRoot'> | null, getting: boolean): string {
  if (!status) return 'Reading the cache…'
  const none = status.server || status.cacheRoot == null
    ? `${status.server ?? 'The server'} serves no model Studio runs yet.`
    : 'Nothing in the cache that Fornax can run yet.'
  return getting ? `${none} Get one above.` : none
}

/**
 * Get models as the placement says. Until it answers, it is as it was before placements (here, this computer's;
 * hosted, nothing yet); one that can't be read (an older backend) leaves it so.
 */
export function getModelsWhile(placement: Placement | null | undefined, hosted: boolean): GetModelsMode | null {
  return placement === undefined ? (hosted ? null : { on: localDownloads }) : getModelsIn(placement, hosted)
}

/** `words` once they have stood for half a second: what the live region says, so it isn't read out on every key. */
function useSettled(words: string): string {
  const [settled, setSettled] = useState(words)
  const settle = useMemo(() => settling(500, setSettled), [])
  useEffect(() => settle(words), [settle, words])
  useEffect(() => settle.cancel, [settle])
  return settled
}

/** Said when the search leaves no model in either list, with a way out, and, where models can be got, a way to add one. */
export function NoMatches({ query, onClear, onAdd }: { query: string; onClear: () => void; onAdd?: () => void }) {
  return (
    <div className="studio-models-none">
      <p>{noneMatch(query)} <Button size="small" intent="quiet" onClick={onClear}>Clear the search</Button></p>
      {onAdd && <p>Not in the catalogue? Add it by its Hugging Face name. <Button size="small" onClick={onAdd}>Add any model…</Button></p>}
    </div>
  )
}

/** The search, trimmed, when it reads as a Hugging Face reference or model page, so the sheet looks it up; else ''. */
export const referenceIn = (query: string): string => ('ref' in parseModel(query.trim()) ? query.trim() : '')
