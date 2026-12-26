'use client'

import { Button, Sheet } from '@liberation-data/desk/react'
import type { CatalogueSet, PullFailure, PullPlan } from './api'
import { refusal, refusalTerms } from './downloads'
import { HubToken } from './HubToken'
import type { ModelDownloads } from './modelDownloads'

/** What the sheet before a download knows: the plan once the Hub has answered, or why it couldn't. */
export interface Asking {
  set: CatalogueSet
  plan: PullPlan | null
  failure: PullFailure | null
}

/**
 * What a download is before it starts: licence, size against free disk, and when the Hub has refused it, why, its terms
 * and the token. Of the set it needs only what it says, so a part of one (the image form's prompt upsampler) has it too.
 */
export function BeforeDownload({ asking, downloads, lastDownload, onCancel, onGet, onTokenChanged }: {
  asking: Omit<Asking, 'set'> & { set: Pick<CatalogueSet, 'title' | 'license' | 'gated' | 'termsUrl'> }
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
