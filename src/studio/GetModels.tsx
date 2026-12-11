'use client'

import { Section, Table } from '@liberation-data/desk/react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { AddModel, pinned } from './AddModel'
import { AddedByYou } from './AddedByYou'
import { addModel, addedKind, loadAdded, removeAdded } from './addedModels'
import type { AddedModel } from './addedModels'
import type { CatalogueSet, ModelLookup, PullFailure, PullProgress } from './api'
import { BeforeDownload } from './BeforeDownload'
import type { Asking } from './BeforeDownload'
import { catalogueColumns } from './catalogueColumns'
import { catalogueEmpty, latest, offered, orderSets, addedFailuresOf, setAction, setFailure, setStage, setStateOf, withoutRefusals } from './downloads'
import type { SetStage } from './downloads'
import type { ModelFiles } from './FilesOnDisk'
import { localDownloads } from './modelDownloads'
import type { ModelDownloads } from './modelDownloads'
import { partialsOf } from './modelFiles'
import type { FileRow } from './modelFiles'
import { catalogueSearchable, matching } from './modelSearch'
import type { Searchable } from './modelSearch'
import { ALL, UNKNOWN_KIND, emptyIn, inSegment } from './modelKinds'
import type { Segment } from './modelKinds'
import { SetDetail } from './SetDetail'
import type { PlanRead } from './SetDetail'

/** What "Add any model…" is asked to open with: `text` to look up ('' for none); `n` counts the asks, so each opens it. */
export interface AddAsk {
  readonly text: string
  readonly n: number
}

/** No reference failed on a server (here, or none said): one function, so an effect on it runs once. */
const NONE_FAILED = (): PullFailure | null => null

/**
 * Fornax's catalogue, to get from inside the studio: each set's state, a Get button, and while it downloads its progress
 * (MB/s, time left) and Cancel. The download belongs to the backend: closing the window doesn't stop it, and opening the
 * window again shows it. Before a download, a sheet says what it is: its licence, its size against the free disk, and for
 * a repo the Hub refuses, its reason, the terms to accept and the token to give. `query` and `segment` are the Models window's
 * search and filter row: only the sets and added models both match are listed, and `onOffered` is told every one offered
 * (null until the catalogue is read), for the row's segments and counts; `onAdded` is told when "Add any model…" adds one.
 * The window's "Add any model…" (the (+) beside its title, and where a search matches nothing) opens the sheet here through `addAsk`;
 * `addButton` is that button, where focus goes when an added model's row is removed.
 * `downloads` is where the files go: this computer's cache, or a Fornax4j server's disk (modelDownloads).
 *
 * It is the Models window's Get models tab (#213): what is downloading, stopped part way, partly there or failed first,
 * then the rest; each row can be chosen, and the chosen one's detail (SetDetail) is beside the list, with the row's own
 * action; the shown set's size is asked of the Hub (as its sheet asks) while `active`. `files` is this computer's cache's files, for a partial download's Discard; `onDownloading` is told how many
 * downloads this window follows, for the tab's badge; `onSetIds` the ids of the sets it offers (null until read), so a
 * partial download no set resumes is said to be of no use.
 */
export function GetModels({ onGot, query = '', segment = ALL, onOffered, downloads = localDownloads, inCache = () => false, onServer = () => false,
  failedOnServer = NONE_FAILED, onAdded = () => {}, addAsk = null, addButton, files = null, onDownloading, onSetIds, active = true }: {
  onGot: () => void
  files?: ModelFiles | null
  /** Whether the list is in view: only then is the shown set's download asked about, for its detail. */
  active?: boolean
  onDownloading?: (count: number) => void
  onSetIds?: (ids: ReadonlySet<string> | null) => void
  /** Told when "Add any model…" adds a model, with its lookup's kind, after its row is listed and its download started. */
  onAdded?: (kind: string | null) => void
  /** The latest ask to open "Add any model…"'s sheet, or null for none yet. */
  addAsk?: AddAsk | null
  /** The window's "Add any model…" button, to focus when a row of "Added by you" is removed. */
  addButton?: RefObject<HTMLButtonElement | null>
  /** Whether this computer's cache has the model's first file, the one Chat loads (repo, path): for "Added by you". */
  inCache?: (repo: string, path: string) => boolean
  /** With a server, whether it lists a reference's model, ready to run, by the kind its lookup said. */
  onServer?: (ref: string, kind: string | null) => boolean
  /** With a server, why it says a reference's last download failed, whoever started it; else null. */
  failedOnServer?: (ref: string, kind: string | null) => PullFailure | null
  query?: string
  segment?: Segment
  onOffered?: (offered: readonly Searchable[] | null) => void
  downloads?: ModelDownloads
}) {
  const [sets, setSets] = useState<CatalogueSet[] | null>(null)
  const [progress, setProgress] = useState<Record<string, PullProgress>>({})
  const [failures, setFailures] = useState<Record<string, PullFailure>>({})
  const [asking, setAsking] = useState<Asking | null>(null)
  const watching = useRef(new Map<string, AbortController>())
  /** The ids this window is pulling or watching, as state, so a failure the server listed before is hidden at once. */
  const [pulling, setPulling] = useState<ReadonlySet<string>>(new Set())
  /**
   * References whose pull here has ended since the status was last read: the failure the server listed for them was of
   * the download before (the server clears it when one starts), so it isn't said until the status is read again.
   */
  const [ended, setEnded] = useState<ReadonlySet<string>>(new Set())
  useEffect(() => setEnded(e => (e.size ? new Set() : e)), [failedOnServer])
  /** Sets this window has got, kept in the list so their row says Downloaded. */
  const [got, setGot] = useState<ReadonlySet<string>>(new Set())

  const [problem, setProblem] = useState<string | null>(null)
  /** The references the backend is downloading, which are watched again as the catalogue's sets are. */
  const [following, setFollowing] = useState<readonly string[]>([])
  /** "Add any model…": open, with the reference to look up ('' for none), or closed. */
  const [adding, setAdding] = useState<string | null>(null)
  /** "Added by you", for where these downloads go: read once, then as this window changes it. */
  const [added, setAdded] = useState<AddedModel[]>(() => loadAdded())
  // Only the latest read of the catalogue is taken: an earlier one answering late would show a download that has since
  // ended as under way, and the effect below would start it again. Likewise a plan asked before the token changed.
  const catalogue = useMemo(latest, [])
  const plans = useMemo(latest, [])
  /** The row chosen, by id: the first is shown until one is. */
  const [picked, pick] = useState<string | null>(null)
  /** What each set's download takes, as asked when it was chosen or its sheet opened, for its detail. */
  const [planned, setPlanned] = useState<Readonly<Record<string, PlanRead>>>({})

  const refresh = useCallback(() => {
    catalogue(downloads.catalogue(), c => {
      setSets(c.models)
      setFollowing(c.following ?? [])
      setProblem(null)
    }, (e: unknown) => {
      setProblem(e instanceof Error ? e.message : String(e))
      setSets(s => s ?? [])
    })
  }, [catalogue, downloads])

  /** Starts the set's download, or watches the one under way, until it ends. */
  const watch = useCallback((id: string) => {
    if (watching.current.has(id)) return
    const abort = new AbortController()
    watching.current.set(id, abort)
    setPulling(p => new Set(p).add(id))
    setFailures(f => {
      const { [id]: _, ...rest } = f
      return rest
    })
    downloads.start(id, e => {
      if (e.event === 'progress') setProgress(p => ({ ...p, [id]: e.data as PullProgress }))
      else if (e.event === 'error') setFailures(f => ({ ...f, [id]: e.data as PullFailure }))
      else if (e.event === 'done') {
        setGot(g => new Set(g).add(id))
        onGot()
      }
    }, abort.signal)
      .catch((err: unknown) => {
        if (!abort.signal.aborted) setFailures(f => ({ ...f, [id]: { id, reason: 'IO', message: err instanceof Error ? err.message : String(err) } }))
      })
      .finally(() => {
        watching.current.delete(id)
        // the failure the server listed before this pull is of the download before it: the catalogue read next says
        // the server's word now, and this pull's own failure, if it failed, is in failures
        setSets(all => all?.map(x => (x.id === id ? { ...x, failure: null } : x)) ?? all)
        setEnded(e => new Set(e).add(id))
        setPulling(p => {
          const next = new Set(p)
          next.delete(id)
          return next
        })
        setProgress(p => {
          const { [id]: _, ...rest } = p
          return rest
        })
        refresh()
      })
  }, [onGot, refresh, downloads])

  useEffect(refresh, [refresh])
  // A download the backend has under way (started before this window opened) is watched again.
  useEffect(() => {
    for (const s of sets ?? []) if (s.downloading) watch(s.id)
    for (const ref of following) watch(ref)
  }, [sets, following, watch])
  // Leaving stops watching, not downloading.
  useEffect(() => () => {
    for (const a of watching.current.values()) a.abort()
  }, [])

  /** Takes what a set's download takes for its detail, as its sheet or its choosing asked. */
  const keepPlan = useCallback((id: string, read: PlanRead) => setPlanned(m => ({ ...m, [id]: read })), [])
  const ask = useCallback((set: CatalogueSet) => {
    setAsking({ set, plan: null, failure: null })
    plans(downloads.plan(set.id),
      plan => {
        setAsking(a => (a?.set.id === set.id ? { ...a, plan } : a))
        keepPlan(set.id, { plan })
      },
      (e: unknown) => {
        const { failure, message } = e as Error & { failure?: PullFailure }
        setAsking(a => (a?.set.id === set.id ? { ...a, failure: failure ?? { id: set.id, reason: 'IO', message } } : a))
      },
    )
  }, [plans, downloads, keepPlan])
  /** Asks what a set's download takes once it is chosen, for its detail: once a set, and not for one all there. */
  const plansAsked = useRef(new Set<string>())
  const askPlan = useCallback((set: CatalogueSet) => {
    if (set.state === 'PRESENT' || plansAsked.current.has(set.id)) return
    plansAsked.current.add(set.id)
    // each answer is kept by its set's id, so one answering after another was asked is still that set's
    downloads.plan(set.id).then(plan => keepPlan(set.id, { plan }),
      (e: unknown) => keepPlan(set.id, { problem: e instanceof Error ? e.message : String(e) }))
  }, [downloads, keepPlan])

  const stageOf = useCallback((s: CatalogueSet): SetStage => setStage(s, progress[s.id] ?? null, failures[s.id], pulling.has(s.id)),
    [progress, failures, pulling])
  const act = useCallback((s: CatalogueSet, action: NonNullable<ReturnType<typeof setAction>>) => {
    if (action === 'Cancel') void downloads.cancel(s.id).finally(refresh)
    else ask(s)
  }, [downloads, refresh, ask])
  const columns = useMemo(() => catalogueColumns({ stageOf, progress, failures, pulling, act }), [stageOf, progress, failures, pulling, act])

  const all = useMemo(() => offered(sets ?? [], got, downloads.server != null), [sets, got, downloads.server])
  const ofKind = useMemo(() => all.filter(s => inSegment(segment, s)), [all, segment])
  const rows = useMemo(() => orderSets(matching(ofKind, query, catalogueSearchable), stageOf), [ofKind, query, stageOf])
  const chosen = rows.find(s => s.id === picked) ?? rows[0] ?? null
  const setIds = useMemo(() => offeredIds(sets && all, problem), [sets, all, problem])
  useEffect(() => onSetIds?.(setIds), [onSetIds, setIds])
  useEffect(() => onDownloading?.(pulling.size), [onDownloading, pulling])
  // the set shown beside the list, chosen or first, has its download's size asked for while the list is in view
  useEffect(() => {
    if (active && chosen) askPlan(chosen)
  }, [active, chosen, askPlan])

  const add = useCallback((lookup: ModelLookup) => {
    const ref = pinned(lookup)
    const kind = addedKind(lookup.kind)
    setAdded(addModel({
      ref, license: lookup.license, licenseLink: lookup.licenseLink, cardUrl: lookup.cardUrl,
      files: lookup.files.map(f => f.path), server: downloads.server, added: new Date().toISOString(), kind,
    }))
    setAdding(null)
    watch(ref)
    onAdded(kind)
  }, [downloads, watch, onAdded])
  const mine = useMemo(() => added.filter(m => m.server === downloads.server), [added, downloads])
  const mineShown = useMemo(() => matching(mine.filter(m => inSegment(segment, addedSearchable(m))), query, addedSearchable), [mine, segment, query])
  const downloaded = useCallback((m: AddedModel) => got.has(m.ref)
    || (downloads.server == null ? m.files[0] != null && inCache(repoOf(m.ref), m.files[0]) : onServer(m.ref, m.kind)), [got, downloads, inCache, onServer])
  const read = sets != null
  const everyOffered = useMemo(() => offeredSearchable(all, mine, downloaded), [all, mine, downloaded])
  useEffect(() => onOffered?.(read ? everyOffered : null), [onOffered, read, everyOffered])
  // each added reference's failure: this page's own pull's, else the one the server lists, as a set's (setFailure)
  const addedFailures = useMemo(() => addedFailuresOf(mine, { failures, failedOnServer, ended, pulling, downloaded }),
    [mine, failures, failedOnServer, ended, pulling, downloaded])
  // Each new ask opens the sheet, with its text to look up: set as it is drawn, as React has a prop's change followed.
  // The ask there is when this is first drawn (Get models off, then on again) was made before it, and isn't reopened.
  const [asked, setAsked] = useState<AddAsk | null>(addAsk)
  if (addAsk !== asked) {
    setAsked(addAsk)
    if (addAsk) setAdding(addAsk.text)
  }

  const sheets = (
    <>
      {asking && (
        <BeforeDownload
          asking={asking}
          downloads={downloads}
          lastDownload={failures[asking.set.id]}
          onCancel={() => setAsking(null)}
          onGet={() => {
            watch(asking.set.id)
            setAsking(null)
          }}
          onTokenChanged={() => {
            // every refusal so far, this set's or another's, was of the token before this one
            setFailures(withoutRefusals)
            ask(asking.set)
          }}
        />
      )}
      {adding != null && <AddModel downloads={downloads} initial={adding} onCancel={() => setAdding(null)} onAdd={add}
        // every refusal so far was of the token before this one (fornax-studio#94)
        onTokenChanged={() => setFailures(withoutRefusals)} />}
    </>
  )

  // As the Installed tab: only the lists scroll, and the chosen set's detail is beside them (#213).
  return (
    <div className={chosen ? 'studio-models-body' : 'studio-models-body studio-models-body-alone'}>
      <div className="studio-models-scroll" role="region" aria-label="Models to get" tabIndex={0}>
        <Section title="Catalogue">
          <Table
            label="Models Fornax4j knows by name"
            rows={rows}
            columns={columns}
            rowId={s => s.id}
            selection="single"
            selected={chosen?.id ?? null}
            onSelect={id => pick(id)}
            empty={emptyIn(all.length, ofKind.length, catalogueEmpty(sets, problem), segment)}
          />
          {sheets}
        </Section>
        {mineShown.length > 0 && (
          <AddedByYou
            models={mineShown}
            progress={progress}
            failures={addedFailures}
            downloaded={downloaded}
            pulling={pulling}
            onGet={m => setAdding(m.ref)}
            onCancel={m => void downloads.cancel(m.ref).finally(refresh)}
            onRemove={m => {
              setAdded(removeAdded(m.ref, m.server))
              // Remove takes its row (and with the last, the list) away, so focus goes to "Add any model…" rather than to nowhere.
              addButton?.current?.focus()
            }}
          />
        )}
      </div>
      {chosen && (
        <div className="studio-models-aside">
          <SetDetail set={chosen} shown={setStateOf(chosen, stageOf(chosen), progress[chosen.id] ?? null)} progress={progress[chosen.id] ?? null}
            failure={setFailure(chosen, failures[chosen.id], pulling.has(chosen.id))} plan={planned[chosen.id]} downloads={downloads}
            action={actionOf(chosen, stageOf(chosen), act)} partials={discardsOf(chosen, stageOf(chosen), files)} onDiscard={r => files?.ask(r)} />
        </div>
      )}
    </div>
  )
}

/** The detail's action for a set, as its row's: its words, and what pressing it does. */
const actionOf = (s: CatalogueSet, stage: SetStage, act: (s: CatalogueSet, a: NonNullable<ReturnType<typeof setAction>>) => void) => {
  const action = setAction(s, stage)
  return action && { label: action, run: () => act(s, action) }
}

/**
 * The partial downloads of a set its detail offers to discard: none while it downloads, as the listing, read before the
 * download, still says partial and the backend refuses to delete a file a download holds; none with a server.
 */
export const discardsOf = (set: CatalogueSet, stage: SetStage, files: ModelFiles | null): FileRow[] =>
  files && stage !== 'downloading' ? partialsOf(set, files.rows) : []

/**
 * The ids of the sets offered, for what Installed says can't be used; null until the catalogue is read, and while it
 * can't be: a failed first read leaves the list empty, and every partial download would then be said to be of no use.
 */
export const offeredIds = (sets: readonly CatalogueSet[] | null, problem: string | null): ReadonlySet<string> | null =>
  sets && problem === null ? new Set(sets.map(s => s.id)) : null

/** The repo a reference names (`org/name`), without its revision or tag. */
const repoOf = (ref: string): string => ref.split(/[@:]/)[0] ?? ref

/**
 * A model added by reference, as the search and filter row see it: by its reference, repo and licence, of the kind its
 * lookup said, else unknown (listed under Chat).
 */
export const addedSearchable = (m: AddedModel): Searchable =>
  ({ name: m.ref, engine: '', kind: m.kind ?? UNKNOWN_KIND, parts: [{ repo: repoOf(m.ref) }], license: m.license })

/**
 * What Get models offers the search and filter row: the catalogue's sets, and the models added by you not yet downloaded
 * (one downloaded is the cache's, or the server's, to count, not one to get).
 */
export const offeredSearchable = (sets: readonly CatalogueSet[], added: readonly AddedModel[], downloaded: (m: AddedModel) => boolean): Searchable[] =>
  [...sets.map(catalogueSearchable), ...added.filter(m => !downloaded(m)).map(addedSearchable)]

