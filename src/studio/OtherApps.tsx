'use client'

import { Button } from '@liberation-data/desk/react'
import { useEffect, useState } from 'react'
import type { Placement } from './api'
import { saidAgain } from './ServerAccess'

/** The key other apps use, as the desktop app says it: whether the server takes one, and the launcher's line why not. */
export interface KeyKept {
  usable: boolean
  says: string
}

/**
 * What Settings → Server says to other apps, for a placement whose server is inside this backend: where other apps on this
 * computer reach it, what happened to the port it wanted, and the key. `key` is undefined until the desktop app answers,
 * and null in a browser or when this start made none (in development, a backend the app didn't start).
 */
export function otherAppsWords(placement: Placement, key: KeyKept | null | undefined): { address: string; port: string | null; key: string | null } {
  const address = `Other apps on this computer can use Studio's models through its Fornax4j Server, at ${placement.server}, as they would any OpenAI-compatible server.`
  const port = placement.portTaken != null
    ? `Another program had port ${placement.portTaken}, so the server took a free one this time. Other apps should use the address shown, and look again after Studio restarts.`
    : null
  const said = key === undefined ? null
    : key == null ? 'They need a key the server takes, sent as a bearer token: the desktop app makes one when it starts the server, or add one with fornax server keys add.'
    : key.usable ? 'They need the key Studio keeps for them, sent as a bearer token.'
    : key.says
  return { address, port, key: said }
}

/**
 * Settings → Server, while the backend runs its models on a Fornax4j Server of its own (FORNAX_STUDIO_ENGINE=server): its address, and the
 * key, which is copied straight to the clipboard by the desktop app and never shown or read by the page.
 */
export function OtherApps({ placement }: { placement: Placement }) {
  const native = typeof window !== 'undefined' ? window.studioNative : undefined
  const [key, setKey] = useState<KeyKept | null | undefined>(native?.serverKey ? undefined : null)
  const [said, setSaid] = useState('')
  const tell = (words: string) => setSaid(held => saidAgain(held, words))

  useEffect(() => {
    if (native?.serverKey) native.serverKey().then(setKey, () => setKey(null))
  }, [native])

  const words = otherAppsWords(placement, key)
  const copyAddress = (address: string) => {
    // Outside a secure context there is no navigator.clipboard: that is said too, as a refusal is.
    Promise.resolve().then(() => navigator.clipboard.writeText(address)).then(() => tell('Address copied'), () => tell('Could not reach the clipboard'))
  }
  const copyKey = () => {
    native?.copyServerKey?.().then(copied => tell(copied ? 'Key copied' : 'Could not copy the key'), () => tell('Could not copy the key'))
  }
  return (
    <div className="desk-text-small studio-other-apps">
      <p>{words.address}</p>
      {words.port && <p>{words.port}</p>}
      {words.key && <p className={key && !key.usable ? 'desk-text-muted' : undefined}>{words.key}</p>}
      <div className="studio-get-token-actions">
        {placement.server && <Button size="small" onClick={() => copyAddress(placement.server ?? '')}>Copy address</Button>}
        {key?.usable && <Button size="small" onClick={copyKey}>Copy key</Button>}
      </div>
      <span className="desk-text-muted" role="status">{said}</span>
    </div>
  )
}
