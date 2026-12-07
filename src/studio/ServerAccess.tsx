'use client'

import { Button } from '@liberation-data/desk/react'
import { useState } from 'react'

/**
 * The reason the backend gives a download the server's own Hugging Face access can't get: a gated or private repo the
 * server can't read, even when this computer could look it up. No token given here reaches the server, so only whoever
 * runs it can install the model there.
 */
export const SERVER_ACCESS = 'SERVER_ACCESS'

/** The command that installs `ref` on the server, as `fornax pull` takes it: for an added model, the pinned reference. */
export const adminCommand = (ref: string): string => `fornax pull ${ref}`

/** What is said in place of the server's own words: plain, and about access, not tokens. */
export const serverAccessWords = (model: string) => ({
  main: `This server can't download ${model}: it needs access the server doesn't have. Ask your admin to install the model on this server.`,
  details: 'The server\'s Hugging Face access doesn\'t reach this model.',
})

/** Copies `command`, then says whether it did (`onCopied`, for a live region). */
export async function copyCommand(command: string, onCopied: (words: string) => void): Promise<void> {
  try {
    await navigator.clipboard.writeText(command)
    onCopied('Command copied')
  } catch {
    onCopied('Could not reach the clipboard')
  }
}

/**
 * What the live region holds next: `words`, or, when it already holds them, `words` with a no-break space toggled on
 * the end, so a second copy changes the text and is said again (a plain space at the end would collapse, unseen).
 */
export const saidAgain = (held: string, words: string): string => (held === words ? `${words}\u00A0` : words)

/** The command, and a button that copies it, named for the model. */
export function CommandToCopy({ command, model, onCopied }: { command: string; model: string; onCopied: (words: string) => void }) {
  return (
    <span className="studio-command">
      <code>{command}</code>
      <Button size="small" aria-label={`Copy command for ${model}`} onClick={() => void copyCommand(command, onCopied)}>Copy</Button>
    </span>
  )
}

/**
 * A download the server's Hugging Face access can't get: what to do (ask the admin), the command that does it for
 * `reference` as the server was asked for it (an added model's pinned reference, or a catalogue row's alias), and what
 * is missing. What copying did is shown, in a live region so it is said too.
 */
export function ServerCantDownload({ model, reference }: { model: string; reference: string }) {
  const [said, setSaid] = useState('')
  const words = serverAccessWords(model)
  return (
    <span className="desk-text-caption studio-server-access">
      <span className="studio-failure">{words.main}</span>
      <CommandToCopy command={adminCommand(reference)} model={model} onCopied={w => setSaid(held => saidAgain(held, w))} />
      <span className="desk-text-muted">{words.details}</span>
      <span className="desk-text-muted" role="status">{said}</span>
    </span>
  )
}
