'use client'

import { Button, Led, Section, Sheet, Table, TextField } from '@liberation-data/desk/react'
import type { Column } from '@liberation-data/desk/react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { hubStatus } from './api'
import type { CatalogueSet, PullFailure, PullPlan, PullProgress } from './api'
import { catalogueEmpty, latest, offered, progressWords, refusal, setState, withoutRefusals } from './downloads'
import { bytes, partsWords } from './format'
import { localDownloads } from './modelDownloads'
import type { ModelDownloads } from './modelDownloads'
import { catalogueSearchable, emptyWords, matching } from './modelSearch'
import { licenseName } from './parts'

const KIND: Record<CatalogueSet['kind'], string> = {
  chat: 'Chat', vision: 'Vision', speech: 'Speech', transcription: 'Transcription', image: 'Image', song: 'Song', video: 'Video',
}

/** What the sheet before a download knows: the plan once the Hub has answered, or why it couldn't. */
interface Asking {
  set: CatalogueSet
  plan: PullPlan | null
  failure: PullFailure | null
}

/**
 * Fornax's catalogue, to get from inside the studio: each set's state, a Get button, and while it downloads its progress
 * (MB/s, time left) and Cancel. The download belongs to the backend: closing the window doesn't stop it, and opening the
 * window again shows it. Before a download, a sheet says what it is: its licence, its size against the free disk, and for
 * a repo the Hub refuses, its reason, the terms to accept and the token to give. `query` is the Models window's search: only
 * the sets it matches are listed, and `onMatches` is told how many (null until the catalogue is read). `downloads` is where
 * the files go: this computer's cache, or a Fornax4j server's disk (modelDownloads).
 */
export function GetModels({ onGot, query = '', onMatches, downloads = localDownloads }: {
  onGot: () => void
  query?: string
  onMatches?: (count: number | null) => void
  downloads?: ModelDownloads
}) {
  const [sets, setSets] = useState<CatalogueSet[] | null>(null)
  const [progress, setProgress] = useState<Record<string, PullProgress>>({})
  const [failures, setFailures] = useState<Record<string, PullFailure>>({})
  const [asking, setAsking] = useState<Asking | null>(null)
  const watching = useRef(new Map<string, AbortController>())
  /** Sets this window has got, kept in the list so their row says Downloaded. */
  const [got, setGot] = useState<ReadonlySet<string>>(new Set())

  const [problem, setProblem] = useState<string | null>(null)
  // Only the latest read of the catalogue is taken: an earlier one answering late would show a download that has since
  // ended as under way, and the effect below would start it again. Likewise a plan asked before the token changed.
  const catalogue = useMemo(latest, [])
  const plans = useMemo(latest, [])

  const refresh = useCallback(() => {
    catalogue(downloads.catalogue(), models => {
      setSets(models)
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
  }, [sets, watch])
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
        const st = setState(s, progress[s.id] ?? null)
        return <span className="studio-state"><Led color={failures[s.id] ? 'red' : st.color} />{failures[s.id] ? 'Failed' : st.words}</span>
      },
    },
    {
      key: 'title', header: 'Model', width: '50%',
      render: s => {
        const p = progress[s.id]
        const failure = failures[s.id]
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
            ) : failure ? (
              <span className="desk-text-caption studio-failure">
                {failure.message}
                {failure.termsUrl && <> <a href={failure.termsUrl} target="_blank" rel="noreferrer">Accept the terms</a></>}
              </span>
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
    { key: 'kind', header: 'Kind', width: '6rem', render: s => KIND[s.kind] },
    {
      key: 'action', header: <span className="studio-sr">Action</span>, width: '6.5rem', align: 'end',
      render: s => s.downloading || progress[s.id]
        ? <Button size="small" onClick={() => void downloads.cancel(s.id).finally(refresh)}>Cancel</Button>
        : s.state === 'PRESENT' ? null
        : <Button size="small" onClick={() => ask(s)}>{s.state === 'PARTIAL' ? 'Resume' : 'Get'}</Button>,
    },
  ], [progress, failures, ask, refresh, downloads])

  const all = useMemo(() => offered(sets ?? [], got), [sets, got])
  const rows = useMemo(() => matching(all, query, catalogueSearchable), [all, query])
  const read = sets != null
  useEffect(() => onMatches?.(read ? rows.length : null), [onMatches, read, rows.length])

  return (
    <Section title="Get models">
      <Table
        label="Models Fornax knows by name"
        rows={rows}
        columns={columns}
        rowId={s => s.id}
        empty={emptyWords(all.length, catalogueEmpty(sets, problem))}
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
    </Section>
  )
}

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
        {downloads.hubToken && (refused || set.gated) && <HubToken message={refused?.message ?? null} termsUrl={refused?.termsUrl ?? set.termsUrl} onChanged={onTokenChanged} />}
      </div>
    </Sheet>
  )
}

/**
 * The Hugging Face token, kept in the system's keychain by the desktop app, which gives it to the backend. The page
 * never reads it back: it only learns whether one is kept. In a browser there is no keychain: set HF_TOKEN instead.
 * With no refusal (a null message) it asks for nothing, and is there only to replace or forget the token kept.
 */
function HubToken({ message, termsUrl, onChanged }: { message: string | null; termsUrl: string | null; onChanged: () => void }) {
  const native = typeof window !== 'undefined' ? window.studioNative : undefined
  const [kept, setKept] = useState<{ set: boolean; usable: boolean } | null>(null)
  const [token, setToken] = useState('')
  const [problem, setProblem] = useState<string | null>(null)

  useEffect(() => {
    if (native) void native.hubToken().then(setKept)
    else void hubStatus().then(h => setKept({ set: h.tokenSet, usable: false }), () => setKept(null))
  }, [native])

  const save = (value: string | null) => {
    if (!native) return
    setProblem(null)
    native.saveHubToken(value).then(r => {
      setKept(r)
      setToken('')
      onChanged()
    }, (e: unknown) => setProblem(e instanceof Error ? e.message : String(e)))
  }

  if (message == null && !(native && kept?.set)) return null
  return (
    <div className="studio-get-token">
      {message != null && (
        <p className="studio-failure">
          {message}
          {termsUrl && <> <a href={termsUrl} target="_blank" rel="noreferrer">Its terms, to accept</a></>}
        </p>
      )}
      {native && kept?.set && <p className="desk-text-small">Fornax4j Studio keeps a token, and sends it before HF_TOKEN or your hf login. Forget it to use those instead.</p>}
      {!native ? (
        <p className="desk-text-small desk-text-muted">
          {kept?.set ? 'The desktop app gave the backend a token: replace or forget it there, then try again.' : 'Set HF_TOKEN for Fornax’s backend to a token that can read this repo, then try again.'}
        </p>
      ) : kept && !kept.usable ? (
        <p className="desk-text-small desk-text-muted">This system has no keychain to keep a token in. Set HF_TOKEN before starting Fornax4j Studio.</p>
      ) : (
        <>
          <TextField
            label={kept?.set ? 'Replace the Hugging Face token' : 'Hugging Face token'}
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={token}
            onChange={e => setToken(e.target.value)}
            help={<>A read token from <a href="https://huggingface.co/settings/tokens" target="_blank" rel="noreferrer">huggingface.co/settings/tokens</a>, kept in your system&apos;s keychain.</>}
            error={problem ?? undefined}
          />
          <div className="studio-get-token-actions">
            <Button size="small" disabled={!token.trim()} onClick={() => save(token)}>Save token</Button>
            {kept?.set && <Button size="small" intent="quiet" onClick={() => save(null)}>Forget token</Button>}
          </div>
        </>
      )}
    </div>
  )
}
