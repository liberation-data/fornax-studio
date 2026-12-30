'use client'

import { Button, Checkbox, Sheet, TextField } from '@liberation-data/desk/react'
import { useEffect, useMemo, useState } from 'react'
import { lookupModel } from './api'
import type { ModelLookup, PullFailure, PullPlan } from './api'
import { latest, refusalTerms, TOKEN_REFUSED } from './downloads'
import { bytes } from './format'
import { HubToken } from './HubToken'
import type { ModelDownloads } from './modelDownloads'
import { parseModel } from './modelReference'

/** Where adding a model is: nothing asked yet, asking the Hub, what it said (and the plan), or its refusal. */
export type AddStep =
  | { readonly step: 'idle' }
  | { readonly step: 'asking'; readonly ref: string }
  | { readonly step: 'read'; readonly ref: string; readonly lookup: ModelLookup; readonly plan: PullPlan | null; readonly planFailure: string | null }
  | { readonly step: 'refused'; readonly ref: string; readonly failure: PullFailure }

/**
 * Whether Download may be pressed: only once the Hub has said what the model is and how big, there is room for it as far
 * as is known here, and the person has ticked that they accept its licence. Nothing else enables it.
 */
export function canDownload(at: AddStep, accepted: boolean, downloads: ModelDownloads): boolean {
  return at.step === 'read' && accepted && at.plan != null && !downloads.tooBig(at.plan)
}

/**
 * The reference to download: the one looked up, pinned to the commit the Hub showed, so the files and the licence
 * accepted are those of what downloads, even if a branch moves meanwhile.
 */
export function pinned(lookup: Pick<ModelLookup, 'id' | 'repo' | 'commit'>): string {
  const tag = /^[^:]+:(.+)$/.exec(lookup.id)?.[1]
  return `${lookup.repo}@${lookup.commit}${tag ? `:${tag}` : ''}`
}

/** The licence as the card states it, in words; "Not stated" when it doesn't, never a guess. */
export const licenceWords = (lookup: Pick<ModelLookup, 'license'>): string => lookup.license ?? 'Not stated'

/** The files' total, or what is known of it. */
export const totalWords = (lookup: Pick<ModelLookup, 'files' | 'bytesTotal'>): string =>
  `${lookup.files.length === 1 ? '1 file' : `${lookup.files.length} files`}, ${lookup.bytesTotal >= 0 ? bytes(lookup.bytesTotal) : 'size not given by Hugging Face'}`

/**
 * A refusal in words to show, whether it is a gated repo's (whose terms the person accepts on Hugging Face, signed
 * in as themselves: Studio links to them and never accepts them), and whether a token given here answers it: a gated
 * repo's, or a token Hugging Face refused for a repo that needs none. Where models run decides whose token is needed.
 */
export function refusalWords(failure: PullFailure, downloads: ModelDownloads): { words: string; gated: boolean; token: boolean } {
  // The lookup is this computer's wherever models run: the token sent is Studio's own, or HF_TOKEN or the hf login here,
  // and the backend's message beneath names which and how to remove it. A token given here replaces either.
  if (failure.reason === TOKEN_REFUSED) {
    return {
      gated: false,
      token: true,
      words: 'Hugging Face refused the token Studio sent, not the repo: its repo is public and not gated, so it needs no token. Replace the token, or remove it as said below.',
    }
  }
  if (failure.reason === 'ACCESS_DENIED') {
    return {
      gated: true,
      token: downloads.hubToken,
      words: downloads.hubToken
        ? 'Its repo is gated: Hugging Face gives it only to people who have accepted its terms, signed in as themselves. Accept them on its page, then give Studio a token of yours that can read it.'
        : `Its repo is gated: Hugging Face gives it only to people who have accepted its terms, signed in as themselves. Studio reads its files from this computer, with HF_TOKEN or your hf login here, and ${downloads.server ?? 'the server'} downloads with its own token: both must be able to read it.`,
    }
  }
  return { gated: false, token: false, words: failure.message }
}

/**
 * "Add any model…": a Hugging Face reference or model page, read strictly (modelReference), then what the Hub says of it
 * (its files and their size, its licence as its card states it, a link to the card), and a checkbox, never ticked for
 * the person, that they accept the licence, without which Download stays off. `onAdd` is given what was read, once
 * Download is pressed; the download itself is the window's, through `downloads`, so it goes where models run.
 */
export function AddModel({ downloads, initial = '', onCancel, onAdd, onTokenChanged = () => {} }: {
  downloads: ModelDownloads
  initial?: string
  onCancel: () => void
  onAdd: (lookup: ModelLookup) => void
  /** Told when the Hugging Face token is changed here, so refusals of the token before are cleared where else they show. */
  onTokenChanged?: () => void
}) {
  const [text, setText] = useState(initial)
  const [problem, setProblem] = useState<string | null>(null)
  const [at, setAt] = useState<AddStep>({ step: 'idle' })
  const [accepted, setAccepted] = useState(false)
  // Only the latest question is answered: an earlier one answering late would show another model under this one's tick.
  const asks = useMemo(latest, [])

  const look = (input: string) => {
    const parsed = parseModel(input, downloads.server != null)
    setAccepted(false)
    if ('problem' in parsed) {
      setProblem(parsed.problem)
      setAt({ step: 'idle' })
      asks(Promise.resolve(null), () => undefined, () => undefined)
      return
    }
    setProblem(null)
    const { ref } = parsed
    setAt({ step: 'asking', ref })
    asks(lookupModel(ref).then(async lookup => {
      try { return { lookup, plan: await downloads.plan(lookup.id), planFailure: null } }
      catch (e) { return { lookup, plan: null, planFailure: e instanceof Error ? e.message : String(e) } }
    }), ({ lookup, plan, planFailure }) => setAt({ step: 'read', ref, lookup, plan, planFailure }), (e: unknown) => {
      const { failure, message } = e as Error & { failure?: PullFailure }
      setAt({ step: 'refused', ref, failure: failure ?? { id: ref, reason: 'IO', message } })
    })
  }

  // A reference given (Get again, from "Added by you") is looked up at once; its licence is still the person's to tick.
  useEffect(() => {
    if (initial) look(initial)
  }, [])

  const ready = canDownload(at, accepted, downloads)
  return (
    <Sheet
      open
      onDismiss={onCancel}
      title="Add any model"
      description={downloads.server == null
        ? 'Any GGUF model on Hugging Face, by its name or its page there, whether or not Fornax4j\'s catalogue has it.'
        : `Any GGUF model on Hugging Face, by its name or its page there, whether or not Fornax4j's catalogue has it, or one of ${downloads.server}'s embedding models or rerankers by its short name.`}
      actions={<>
        <Button onClick={onCancel}>Cancel</Button>
        <Button intent="default" disabled={!ready} onClick={() => at.step === 'read' && onAdd(at.lookup)}>Download</Button>
      </>}
    >
      <AddModelBody
        text={text}
        onText={t => {
          // what was read was of the text before: it, and the tick given for it, go with it
          setText(t)
          setProblem(null)
          setAccepted(false)
          setAt({ step: 'idle' })
          asks(Promise.resolve(null), () => undefined, () => undefined)
        }}
        onLook={() => look(text)}
        problem={problem}
        at={at}
        accepted={accepted}
        onAccepted={setAccepted}
        downloads={downloads}
        onTokenChanged={() => {
          onTokenChanged()
          look(text)
        }}
      />
    </Sheet>
  )
}

/** The sheet's content, apart from its buttons: the field, what the Hub said or why not, and the licence's checkbox. */
export function AddModelBody({ text, onText, onLook, problem, at, accepted, onAccepted, downloads, onTokenChanged }: {
  text: string
  onText: (text: string) => void
  onLook: () => void
  problem: string | null
  at: AddStep
  accepted: boolean
  onAccepted: (accepted: boolean) => void
  downloads: ModelDownloads
  onTokenChanged: () => void
}) {
  const refused = at.step === 'refused' ? refusalWords(at.failure, downloads) : null
  return (
    <div className="studio-get-sheet studio-add">
      {/* until the Hub answers: then what it said, and the licence to tick, take its place */}
      {at.step === 'idle' && <AddIntro downloads={downloads} />}
      <form
        className="studio-add-ask"
        onSubmit={e => {
          e.preventDefault()
          onLook()
        }}
      >
        <TextField
          label="Hugging Face reference or model page"
          placeholder="org/name:Q4_K_M"
          autoComplete="off"
          spellCheck={false}
          value={text}
          onChange={e => onText(e.target.value)}
          help={`org/name:Q4_K_M, org/name@commit:Q4_K_M, ${downloads.server == null ? 'or ' : ''}https://huggingface.co/org/name${downloads.server == null ? '' : ', or an embedding model\'s or reranker\'s short name, such as bge-m3'}`}
          error={problem ?? undefined}
        />
        <Button type="submit" disabled={!text.trim() || at.step === 'asking'}>Look up</Button>
      </form>
      <div role="status" className="studio-add-status">
        {/* the field's error, and that the Hub has answered, are said as well as shown: focus stays in the field */}
        {problem && <span className="studio-sr">{problem}</span>}
        {at.step === 'read' && <span className="studio-sr">What Hugging Face has for {at.ref} is below, with its licence to accept.</span>}
        {at.step === 'asking' && <p className="desk-text-small desk-text-muted">Asking Hugging Face about {at.ref}…</p>}
        {at.step === 'refused' && refused && (
          <p className="studio-failure studio-add-refusal">
            {refused.words}
            {refused.gated && !downloads.hubToken && at.failure.termsUrl && <> <a className="desk-link" href={at.failure.termsUrl} target="_blank" rel="noreferrer">Its page, where its terms are</a></>}
          </p>
        )}
      </div>
      {at.step === 'refused' && refused?.token && (
        <HubToken message={at.failure.message} termsUrl={refusalTerms(at.failure, null)} onChanged={onTokenChanged} />
      )}
      {at.step === 'read' && <Read at={at} accepted={accepted} onAccepted={onAccepted} downloads={downloads} />}
    </div>
  )
}

/**
 * Before a name is given, what adding one means: the model's own licence, which the person accepts here; what a gated
 * repo needs, and whose token reads it (this computer's; with a server, its own as well, which Studio can't give); and
 * which files come.
 */
export function AddIntro({ downloads }: { downloads: ModelDownloads }) {
  return (
    <ul className="studio-add-intro desk-text-small">
      <li>Its own licence applies, not Studio&apos;s: Look up shows it, and nothing downloads until you accept it.</li>
      <li>
        A gated repo also needs its terms accepted on its Hugging Face page, and a{' '}
        <a className="desk-link" href="https://huggingface.co/settings/tokens" target="_blank" rel="noreferrer">token</a> that can read it:{' '}
        {downloads.server == null
          ? 'Studio sends the one it keeps (it asks for one if Hugging Face refuses), else HF_TOKEN or your hf login here.'
          : `Studio looks it up with HF_TOKEN or your hf login here, and ${downloads.server} downloads with its own token, which Studio can’t give it.`}
      </li>
      <li>
        It fetches the GGUF file the name picks: the quantisation after the colon (<code>:Q4_K_M</code>), or with none the
        repo&apos;s only model, with every part of one split in parts.{' '}
        {downloads.server == null ? 'They go into the Hugging Face cache here.' : `They go to ${downloads.server}.`}
      </li>
    </ul>
  )
}

/** What the Hub said: the reference, the files and their size, the licence and the card; then the tick. */
function Read({ at, accepted, onAccepted, downloads }: {
  at: Extract<AddStep, { step: 'read' }>
  accepted: boolean
  onAccepted: (accepted: boolean) => void
  downloads: ModelDownloads
}) {
  const { lookup, plan, planFailure } = at
  const tooBig = plan != null && downloads.tooBig(plan)
  return (
    <>
      <dl className="studio-add-facts">
        <dt>Reference</dt>
        <dd><code>{lookup.id}</code>{lookup.architecture && <span className="desk-text-muted"> · {lookup.architecture}</span>}</dd>
        <dt>Files</dt>
        <dd>
          {totalWords(lookup)}
          <ul className="studio-add-files">
            {lookup.files.map(f => <li key={f.path}><code>{f.path}</code> <span className="desk-text-muted">{f.size >= 0 ? bytes(f.size) : 'size not given'}</span></li>)}
          </ul>
        </dd>
        <dt>Licence</dt>
        <dd>
          {licenceWords(lookup)}
          {lookup.license == null && <span className="desk-text-muted">: its card doesn&apos;t say. Read the card before you use it.</span>}
          {lookup.licenseLink && <> · <a className="desk-link" href={lookup.licenseLink} target="_blank" rel="noreferrer">Read the licence</a></>}
        </dd>
        <dt>Card</dt>
        <dd><a className="desk-link" href={lookup.cardUrl} target="_blank" rel="noreferrer">{lookup.repo} on Hugging Face</a></dd>
      </dl>
      {lookup.gated && (
        <p className="desk-text-small">
          {downloads.hubToken
            ? 'Its repo is gated: Hugging Face lets the token sent here read it.'
            : `Its repo is gated: ${downloads.server ?? 'the server'} downloads it with its own Hugging Face token, which must be able to read it.`}
        </p>
      )}
      <p className="desk-text-small">{plan ? downloads.sizeWords(plan) : planFailure ? null : 'Working out what is already here…'}</p>
      {planFailure && <p className="studio-failure">{planFailure}</p>}
      {tooBig && <p className="studio-failure">There isn&apos;t room: free some disk, or point HF_HUB_CACHE at a bigger one.</p>}
      <Checkbox
        checked={accepted}
        onChange={onAccepted}
        label="I accept this model's licence"
        description={lookup.license == null
          ? 'Its card states no licence: ticking this says you have read the card and accept its terms. Studio accepts nothing for you.'
          : `${lookup.license}, as its card states it. Ticking this is your acceptance; Studio accepts nothing for you.`}
      />
    </>
  )
}
