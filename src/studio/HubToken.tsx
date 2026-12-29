'use client'

import { Button, TextField } from '@liberation-data/desk/react'
import { useEffect, useState } from 'react'
import { hubStatus } from './api'

/**
 * The Hugging Face token, kept in the system's keychain by the desktop app, which gives it to the backend. The page
 * never reads it back: it only learns whether one is kept. In a browser there is no keychain: set HF_TOKEN instead.
 * With no refusal (a null message) it asks for nothing, and is there only to replace or forget the token kept.
 */
export function HubToken({ message, termsUrl, onChanged }: { message: string | null; termsUrl: string | null; onChanged: () => void }) {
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
          {termsUrl && <> <a className="desk-link" href={termsUrl} target="_blank" rel="noreferrer">Its terms, to accept</a></>}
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
            help={<>A read token from <a className="desk-link" href="https://huggingface.co/settings/tokens" target="_blank" rel="noreferrer">huggingface.co/settings/tokens</a>, kept in your system&apos;s keychain.</>}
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
