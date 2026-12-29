'use client'

import { Button, Pane, SegmentedControl, Tabs, TextField, useCommand, useWindowNote } from '@liberation-data/desk/react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Model, Placement, Status } from './api'
import { offersContext } from './contextSizes'
import { useOpenAnatomy } from './Anatomy'
import { ContextSheet } from './ContextSheet'
import type { ContextAction } from './ContextSheet'
import { PinnedConfirm, stillAsking } from './PinnedConfirm'
import type { PinnedAsking } from './PinnedConfirm'
import { filesNotice, useModelFiles } from './FilesOnDisk'
import { GetModels } from './GetModels'
import type { AddAsk } from './GetModels'
import { isHosted } from './hosted'
import { Installed } from './Installed'
import { idleSpan, modelActions } from './modelActions'
import type { ModelActions } from './modelActions'
import { getModelsIn, localDownloads } from './modelDownloads'
import { groupsShown } from './modelGroups'
import type { DetailActions } from './ModelDetail'
import { listedAt, listedFailure, listedOn, readyOnServer, serverAddress } from './modelList'
import type { GetModelsMode } from './modelDownloads'
import { ALL, UNKNOWN_KIND, emptyIn, inSegment, segmentAccessibleLabel, segmentIn, segmentLabel, segmentOnTyping, segmentsShown } from './modelKinds'
import type { Segment } from './modelKinds'
import { cachedSearchable, clearOnEscape, matching, noneMatch, resultWords, searchWords, settling } from './modelSearch'
import type { Searchable } from './modelSearch'
import { parseModel } from './modelReference'
import { defaultView, installedOf, modelsTabs } from './modelsTabs'
import type { ModelsView } from './modelsTabs'
import { useStudio } from './state'
import { usePlacement } from './usePlacement'
import { useServerChoice } from './ServerChoice'

/** What the (+) beside the Models title does, its accessible name and its tooltip. */
export const ADD_ANY = 'Add any model…'
/** A plus, and a magnifier, as 24-unit paths drawn in the text's colour. */
const PLUS = 'M12 5v14M5 12h14'
const MAGNIFIER = 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4.5-4.5'

/** A small line glyph, decorative: what it is for is said by the control it is in. */
function Glyph({ d }: { d: string }) {
  return (
    <svg className="studio-glyph" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d={d} /></svg>
  )
}

/** The command Ctrl+F (⌘F on a Mac) performs: in the Models window, to its search (App binds the key). */
export const FIND_MODELS = 'studio.models.find'

/** What Get models offers while it is off: nothing, one array so what is worked out from it isn't worked out again. */
const NOTHING_OFFERED: readonly Searchable[] = []

/**
 * The models Fornax can run from the Hugging Face cache, which are loaded, and the ones to get, on two tabs (#213): Installed
 * and Get models. Memory is a window of its own.
 * One filter row above both tabs narrows both lists: a segment per kind there is a model of, and Tools when one calls tools (modelKinds), and a search across every kind
 * that counts its matches in each, and on the tab not chosen; it lasts while the window is open and is not kept.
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
  const { status, problem, refresh, load, unload, pin, failures, largerContext, askLargerContext } = useStudio()
  // The tab chosen (#213): none until the person chooses or the status is first read, then it lasts while the window is open.
  const [chosenView, setView] = useState<ModelsView | null>(null)
  // A Load or Pin of a model that takes a context size asks which first; any other loads or pins at once.
  // Held by id: the sheet is drawn with the model as the list has it now, and goes when it is loaded, loading or gone.
  const [sizing, setSizing] = useState<{ id: string; action: ContextAction; above?: number | null } | null>(null)
  const sizingModel = stillSizing(sizing?.id ?? null, status?.models ?? [])
  // A pinned model's unload or unpin, asked first; it goes if the model is gone, unloaded or unpinned meanwhile.
  const [asking, setAsking] = useState<PinnedAsking | null>(null)
  const askingModel = stillAsking(asking, status?.models ?? [])
  useEffect(() => {
    if (sizing && !sizingModel) setSizing(null)
  }, [sizing, sizingModel])
  useEffect(() => {
    if (asking && !askingModel) setAsking(null)
  }, [asking, askingModel])
  // A larger context asked for from the chat: the picker opens once the model is unloaded, and the ask is dropped
  // where it can't be (the unload failed, or the model is gone or takes no size).
  useEffect(() => {
    if (!largerContext || !status) return
    const next = largerContextStep(largerContext.id, status.models, failures)
    if (next === 'wait') return
    if (next === 'open') {
      // on the Installed tab, so the model it loads is in view
      setView('installed')
      setSizing({ id: largerContext.id, action: largerContext.pinned ? 'pin' : 'load', above: largerContext.above })
    }
    askLargerContext(null)
  }, [largerContext, status, failures, askLargerContext])
  // With a server, the list is the server's models, not this computer's cache (the backend's ModelListing); one set in
  // Settings that can't be used has no address to show, but is still not this computer's cache.
  const server = listedOn(status)
  // Where the list is, once, in the title bar ("Models — 127.0.0.1:36599", fornax-studio#236), as Worlds says its request
  // there; off a desk, where no title bar takes it, the footer says it instead.
  const address = serverAddress(server)
  const addressInTitleBar = useWindowNote(address)
  // The files on disk are this computer's cache alone: with a server its models are on its disk, and hosted there is no
  // cache here, so no model's detail lists its files, and nothing is said to be of no use.
  const filesHere = !server && !hosted
  // What Installed lists, counts and searches; null until the status is read. The rest of the status is Get models' to offer.
  const installed = useMemo(() => status && installedOf(status.models, server !== null), [status, server])
  // Read again when the polled status lists another place, so Get models follows a switch made while it is open, and
  // on each change of the desktop app's server choice (its `seq`), so what it holds back follows a switch at once.
  // Read again for another server, and on Refresh: the same server may start taking loads, or change its idle span.
  const [placementAsked, askPlacement] = useState(0)
  const seq = useServerChoice()?.seq
  // both counts only rise, so their sum moves whenever either does
  const placement = usePlacement(server, placementAsked + (seq ?? 0))
  // Memoized: a server's downloads are a new object each time, and Get models reads the catalogue again when they change.
  const placed = useMemo(() => getModelsWhile(placement, hosted), [placement, hosted])
  const mode = getModels === undefined ? placed : getModels
  // Get models is on: what "Add any model…" adds is downloaded where models run.
  const canAdd = mode != null && 'on' in mode
  const placedActions = useMemo(() => modelActions(placement, hosted, server), [placement, hosted, server])
  const actions = givenActions ?? placedActions
  // How long a load lasts on the server, unpinned: said where Pin is offered, as that is what keeps one loaded.
  const idle = actions.pin ? idleSpan(placement) : null
  // One read of the files on disk, for an installed model's files, those of no use, and a catalogue set's Discard; read
  // again on Refresh, and when Get models gets a model, whose partial download is then its files.
  const [filesAsked, askFiles] = useState(0)
  const files = useModelFiles({ here: filesHere, asked: placementAsked + filesAsked, onChanged: refresh })
  const got = useCallback(() => { refresh(); askFiles(n => n + 1) }, [refresh])
  // What Get models says of itself: the sets it offers (for which partial downloads are of no use), and its downloads.
  const [setIds, setSetIds] = useState<ReadonlySet<string> | null>(null)
  const [downloading, setDownloading] = useState(0)
  // With Get models off, or not known yet, there is nothing to get, so none of the matches can be.
  const [gettable, setOffered] = useState<readonly Searchable[] | null>(null)
  const getting = mode != null && 'on' in mode
  const offered = getting ? gettable : NOTHING_OFFERED
  const searching = searchWords(query).length > 0
  // The search spans every kind: the counts and what is said are of every match, and the segment narrows what is listed.
  const offeredMatches = useMemo(() => offered && matching(offered, query, s => s), [offered, query])
  const offeredCount = offeredMatches?.length ?? null
  const cachedMatches = useMemo(() => matching(installed ?? [], query, cachedSearchable), [installed, query])
  const cachedCount = installed ? cachedMatches.length : null
  const shown = useMemo(() => segmentsShown(
    [...(installed ?? []), ...(offered ?? [])],
    searching ? [...cachedMatches, ...(offeredMatches ?? [])] : null,
  ), [installed, offered, searching, cachedMatches, offeredMatches])
  const segment = segmentIn(chosen, shown)
  const cachedOfKind = installed?.filter(m => inSegment(segment, m)).length ?? 0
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
  // "Add any model…", the (+) beside the title and where a search matches nothing: each press opens Get models' sheet, with the
  // search when it is a reference (so it is looked up at once), else empty.
  const addButton = useRef<HTMLButtonElement>(null)
  const [addAsk, setAddAsk] = useState<AddAsk | null>(null)
  // The (+) is pressed from the Installed tab too: show Get models, where the model added and its download are listed.
  const askToAdd = (text: string) => {
    setView('get')
    setAddAsk(a => ({ text, n: (a?.n ?? 0) + 1 }))
  }
  const clear = () => {
    onQuery('')
    input.current?.focus()
  }
  const type = (next: string) => {
    onSegment(segmentOnTyping(query, next, segment))
    onQuery(next)
  }
  useCommand(FIND_MODELS, () => {
    // the search is above both tabs, so it is in view whichever is chosen
    input.current?.focus()
    input.current?.select()
  })

  // One row a model, whatever kinds it does: grouped from every model listed, so a set with one kind in the segment or
  // the search shows whole.
  const groups = useMemo(() => groupsShown(installed ?? [], cached), [installed, cached])
  const openAnatomy = useOpenAnatomy()
  const act = useMemo(() => detailActions({ load, unload, pin }, setSizing, setAsking, openAnatomy), [load, unload, pin, openAnatomy])
  // The tab row is there where models can be got; Installed is chosen at first, and Get models when nothing is installed.
  // Chosen once both the status and Get models are known: hosted, Get models is off until the placement is read.
  const tabbed = getting
  const view = tabbed ? chosenView ?? defaultView(installed, getting) : 'installed'
  useEffect(() => {
    if (chosenView === null && installed && getting) setView(defaultView(installed, getting))
  }, [chosenView, installed, getting])
  const tabs = modelsTabs({
    server: server !== null, view, searching, installedMatches: groups.length, downloading,
    getMatches: offeredMatches && offeredMatches.filter(s => inSegment(segment, s)).length,
  })

  /** The window's content: the filter row, then each tab's lists and its chosen one's detail. */
  const modelsScreen = (
    <div className="studio-models studio-models-fill">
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
          {/* "Search" and a magnifier inside the field, before what is typed (#209): drawn over it, so a click on them
              reaches the field, and hidden from assistive technology, which has the field's own label */}
          <span className="studio-search-lead" aria-hidden="true"><Glyph d={MAGNIFIER} />Search</span>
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
        </div>
      </div>
      <p className="studio-sr" role="status">{announced}</p>
      {nothing && <NoMatches query={query} onClear={clear} onAdd={canAdd ? () => askToAdd(referenceIn(query)) : undefined} />}
      {filesNotice(files)}
      {/* Only the lists scroll (fornax-studio#206): the kinds and the search stay above them, and the chosen model's
          detail stays beside them, scrolling on its own when it is taller than the window. Both tabs stay mounted
          (#213), so switching keeps each one's chosen row and a download's progress. */}
      <div className="studio-tab" hidden={view !== 'installed'}>
        <Installed groups={groups} server={server} actions={actions} idle={idle} act={act} files={filesHere ? files : null} setIds={setIds}
          empty={emptyIn(installed?.length ?? 0, cachedOfKind, listEmpty(status, getting), segment)}
          lead={<>
            {actions.note && <p className="studio-get-off desk-text-small desk-text-muted">{actions.note}</p>}
            {mode && 'off' in mode && mode.off && <p className="studio-get-off desk-text-small desk-text-muted">{mode.off}</p>}
          </>} />
      </div>
      {mode && 'on' in mode && (
        <div className="studio-tab" hidden={view !== 'get'}>
          {/* keyed by where it downloads to: its own pulls' failures and progress are of that place, not the next */}
          <GetModels key={mode.on.server ?? ''} onGot={got} query={query} segment={segment} onOffered={setOffered} downloads={mode.on} inCache={inCache} onServer={onServer}
            failedOnServer={failedOnServer} onAdded={kind => { if (!inSegment(segment, { kind: kind ?? UNKNOWN_KIND })) onSegment(ALL) }}
            addAsk={addAsk} addButton={addButton} files={filesHere ? files : null} onDownloading={setDownloading} onSetIds={setSetIds}
            active={view === 'get'} />
        </div>
      )}
    </div>
  )

  return (
    <Pane
      label="Models"
      header={
        // PaneHeader's line, with "Add any model…" a (+) beside the title (fornax-studio#209), its words its name and its
        // tooltip: beside the heading rather than in it, which PaneHeader's title is, so the heading is named "Models" alone.
        // Desk's own class names, until PaneHeader has a slot beside its title (liberation-data/desk#234)
        <div className="desk-pane-title">
          <h2 className="desk-pane-title-text studio-models-title">Models</h2>
          {canAdd && <Button ref={addButton} size="small" intent="quiet" className="studio-models-add" icon={<Glyph d={PLUS} />}
            aria-label={ADD_ANY} title={ADD_ANY} onClick={() => askToAdd('')} />}
          <div className="desk-pane-title-actions">
            <Button size="small" intent="quiet" onClick={() => { refresh(); askPlacement(n => n + 1) }}>Refresh</Button>
          </div>
        </div>
      }
      footer={status && !(address && addressInTitleBar) && <p className="studio-footnote desk-text-caption desk-text-muted">{server ? `Models on ${server}` : `Hugging Face cache: ${status.cacheRoot ?? ''}`}</p>}
    >
      {tabbed
        // Installed and Get models, on a tab row of their own (#213, as Jasper decided), the filter row above both; where
        // models can't be got, the window is the installed models alone, without the row.
        ? <Tabs className="studio-models-tabs" label="Models window" value={view} onChange={setView} tabs={tabs}>{modelsScreen}</Tabs>
        : modelsScreen}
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
      {asking && askingModel && (
        <PinnedConfirm what={asking.what} name={askingModel.name} onKeep={() => setAsking(null)}
          onGo={() => { setAsking(null); void (asking.what === 'unload' ? unload(asking.id) : pin(asking.id, false)) }} />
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

/**
 * What the detail's buttons do: load, unload and pin at once, without waiting for the answer (a failure is kept for the
 * model), and for a model that takes a context size, `size` opens the picker for it, which loads or pins with the size chosen.
 */
export const detailActions = (
  studio: { load: (id: string) => Promise<unknown>; unload: (id: string) => Promise<unknown>; pin: (id: string, pinned: boolean) => Promise<unknown> },
  size: (sizing: { id: string; action: ContextAction }) => void,
  ask: (asking: PinnedAsking) => void,
  anatomy: (id: string, name: string) => void,
): DetailActions => ({
  load: id => void studio.load(id),
  unload: id => void studio.unload(id),
  pin: (id, on) => void studio.pin(id, on),
  size: (id, action) => size({ id, action }),
  ask: (id, what) => ask({ id, what }),
  anatomy,
})

/** What the list says when it has no models: what is read, and where; with Get models on, to get one there. */
export function listEmpty(status: Pick<Status, 'server' | 'cacheRoot'> | null, getting: boolean): string {
  if (!status) return 'Reading the cache…'
  const none = status.server || status.cacheRoot == null
    ? `${status.server ?? 'The server'} serves no model Studio runs yet.`
    : 'Nothing in the cache that Fornax can run yet.'
  return getting ? `${none} Get one from Get models.` : none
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
