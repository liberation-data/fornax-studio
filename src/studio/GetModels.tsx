'use client'

import { Button, Led, Section, Sheet, Table } from '@liberation-data/desk/react'
import type { Column } from '@liberation-data/desk/react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { AddModel, pinned } from './AddModel'
import { AddedByYou } from './AddedByYou'
import { addModel, addedKind, loadAdded, removeAdded } from './addedModels'
import type { AddedModel } from './addedModels'
import { serverOnly } from './api'
import type { CatalogueSet, ModelLookup, PullFailure, PullPlan, PullProgress } from './api'
import { catalogueEmpty, latest, offered, progressWords, refusal, refusalTerms, addedFailuresOf, setFailure, setStateShown, withoutRefusals } from './downloads'
import { bytes, partsWords } from './format'
import { HubToken } from './HubToken'
import { SERVER_ACCESS, ServerCantDownload } from './ServerAccess'
import { localDownloads } from './modelDownloads'
import type { ModelDownloads } from './modelDownloads'
import { catalogueSearchable, matching } from './modelSearch'
import type { Searchable } from './modelSearch'
import { ALL, UNKNOWN_KIND, emptyIn, inSegment } from './modelKinds'
import type { Segment } from './modelKinds'
import { licenseName } from './parts'

const KIND: Record<CatalogueSet['kind'], string> = {
  chat: 'Chat', vision: 'Vision', speech: 'Speech', transcription: 'Transcription', image: 'Image', song: 'Song', video: 'Video',
  embedding: 'Embedding',
}

/**
 * A set's kind in its row. One Studio has no window for (speech or embedding, offered only with a server) is for the server's other
 * apps (fornax-studio#147), as the server's listed models of that kind say (#141).
 */
export function SetKind({ kind }: { kind: CatalogueSet['kind'] }) {
  return serverOnly(kind)
    ? <div className="studio-model-name"><span>{KIND[kind]}</span><span className="desk-text-caption desk-text-muted">For its other apps</span></div>
    : <>{KIND[kind]}</>
}

/** What the sheet before a download knows: the plan once the Hub has answered, or why it couldn't. */
interface Asking {
  set: CatalogueSet
  plan: PullPlan | null
  failure: PullFailure | null
}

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
 */
export function GetModels({ onGot, query = '', segment = ALL, onOffered, downloads = localDownloads, inCache = () => false, onServer = () => false,
  failedOnServer = NONE_FAILED, onAdded = () => {}, addAsk = null, addButton }: {
  onGot: () => void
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

  const ask = useCallback((set: CatalogueSet) => {
    setAsking({ set, plan: null, failure: null })
    plans(downloads.plan(set.id),
      plan => setAsking(a => (a?.set.id === set.id ? { ...a, plan } : a)),
      (e: unknown) => {
        const { failure, message } = e as Error & { failure?: PullFailure }
        setAsking(a => (a?.set.id === set.id ? { ...a, failure: failure ?? { id: set.id, reason: 'IO', message } } : a))
      },
    )
  }, [plans, downloads])

  const columns = useMemo<Column<CatalogueSet>[]>(() => [
    {
      key: 'state', header: 'State', width: '9.5rem',
      render: s => {
        const st = setStateShown(s, progress[s.id] ?? null, failures[s.id], pulling.has(s.id))
        return <span className="studio-state"><Led color={st.color} />{st.words}</span>
      },
    },
    {
      key: 'title', header: 'Model', width: '50%',
      render: s => {
        const p = progress[s.id]
        const failure = setFailure(s, failures[s.id], pulling.has(s.id))
        return (
          <div className="studio-model-name">
            <span>
              {s.title}
              {s.license && <span className="studio-badge" title={s.license}>{licenseName(s.license)}</span>}
              {s.gated && <span className="studio-badge" title="Hugging Face gives it only to those who have accepted its terms">gated</span>}
            </span>
            {p ? (
              <>
                <div className="studio-meter-track" role="progressbar" aria-label={`Downloading ${s.title}`}
                  aria-valuemin={0} aria-valuemax={100} aria-valuenow={p.fraction >= 0 ? Math.round(p.fraction * 100) : undefined}>
                  <div className="studio-meter-fill" style={{ width: `${Math.max(0, p.fraction) * 100}%` }} />
                </div>
                <span className="desk-text-caption desk-text-muted">{progressWords(p)}</span>
              </>
            ) : failure?.reason === SERVER_ACCESS ? (
              <ServerCantDownload model={s.title} reference={s.id} />
            ) : failure ? (
              <SetFailureWords failure={failure} />
            ) : (
              <span className="desk-text-caption desk-text-muted">
                {partsWords(s.parts)}
                {s.state === 'PARTIAL' && ` · ${bytes(s.bytesOnDisk)} so far`}
              </span>
            )}
          </div>
        )
      },
    },
    { key: 'kind', header: 'Kind', width: '6rem', render: s => <SetKind kind={s.kind} /> },
    {
      key: 'action', header: <span className="studio-sr">Action</span>, width: '6.5rem', align: 'end',
      render: s => s.downloading || progress[s.id]
        ? <Button size="small" onClick={() => void downloads.cancel(s.id).finally(refresh)}>Cancel</Button>
        : s.state === 'PRESENT' ? null
        : <Button size="small" onClick={() => ask(s)}>{s.state === 'PARTIAL' ? 'Resume' : 'Get'}</Button>,
    },
  ], [progress, failures, pulling, ask, refresh, downloads])

  const all = useMemo(() => offered(sets ?? [], got, downloads.server != null), [sets, got, downloads.server])
  const ofKind = useMemo(() => all.filter(s => inSegment(segment, s)), [all, segment])
  const rows = useMemo(() => matching(ofKind, query, catalogueSearchable), [ofKind, query])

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

  return (
    <>
    <Section title="Get models">
      <Table
        label="Models Fornax4j knows by name"
        rows={rows}
        columns={columns}
        rowId={s => s.id}
        empty={emptyIn(all.length, ofKind.length, catalogueEmpty(sets, problem), segment)}
      />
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
    </>
  )
}

/** A set's failure in its row: its words, and the terms to accept when a gated repo was refused (none for a refused token). */
export function SetFailureWords({ failure }: { failure: PullFailure }) {
  const terms = refusalTerms(failure, null)
  return (
    <span className="desk-text-caption studio-failure">
      {failure.message}
      {terms && <> <a href={terms} target="_blank" rel="noreferrer">Accept the terms</a></>}
    </span>
  )
}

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

/** What a download is before it starts: licence, size against free disk, and when the Hub has refused it, why, its terms and the token. */
function BeforeDownload({ asking, downloads, lastDownload, onCancel, onGet, onTokenChanged }: {
  asking: Asking
  downloads: ModelDownloads
  lastDownload: PullFailure | undefined
  onCancel: () => void
  onGet: () => void
  onTokenChanged: () => void
}) {
  const { set, plan, failure } = asking
  const tooBig = plan != null && downloads.tooBig(plan)
  // A server's Hub refusal is of its own token, which nothing here can change.
  const refused = downloads.hubToken ? refusal(failure, lastDownload) : null
  return (
    <Sheet
      open
      onDismiss={onCancel}
      title={`Get ${set.title}`}
      description={plan ? downloads.sizeWords(plan) : failure ? null : downloads.server ? `Asking ${downloads.server}…` : 'Asking Hugging Face for its size…'}
      actions={<>
        <Button onClick={onCancel}>Cancel</Button>
        <Button intent="default" disabled={!plan || tooBig} onClick={onGet}>Download</Button>
      </>}
    >
      <div className="studio-get-sheet">
        {set.license && (
          <p><strong>Licence:</strong> {set.license}. Check that it allows what you mean to do before you download it.</p>
        )}
        {tooBig && <p className="studio-failure">There isn&apos;t room: free some disk, or point HF_HUB_CACHE at a bigger one.</p>}
        {failure && !refused && <p className="studio-failure">{failure.message}</p>}
        {!downloads.hubToken && set.gated && (
          <p>Its repo is gated: the server downloads it with its own Hugging Face token, which must be able to read it.</p>
        )}
        {downloads.hubToken && (refused || set.gated) && <HubToken message={refused?.message ?? null} termsUrl={refusalTerms(refused, set.termsUrl)} onChanged={onTokenChanged} />}
      </div>
    </Sheet>
  )
}
