'use client'

import { Button, TextField } from '@liberation-data/desk/react'
import { useEffect, useState } from 'react'
import { memorySettings, saveBudget } from './api'
import type { MemorySettings as Memory } from './api'
import { bytes } from './format'

const GB = 2 ** 30

/** A budget as typed, in GB: a number above 0, else null. */
export function typedBudget(text: string): number | null {
  const gb = Number(text.trim())
  return text.trim() !== '' && Number.isFinite(gb) && gb > 0 ? gb : null
}

/** What the section says of the budget: the one in force and who chose it, and what the next start takes. */
export function budgetWords(m: Memory): string[] {
  const now = `Models loaded here may hold up to ${bytes(m.budgetBytes)} of memory now`
  const by = m.source === 'default' ? ' (the default)' : m.source === 'settings' ? ' (set here)' : ''
  const lines = [`${now}${by}.`]
  if (m.source === 'property' || m.source === 'environment') {
    const name = m.source === 'property' ? 'fornax.studio.budget' : 'FORNAX_STUDIO_BUDGET_GB'
    lines.push(`${name} sets it when Studio starts, and wins over the budget saved here.`)
    return lines
  }
  const next = m.savedGb ?? m.defaultGb
  if (Math.round(next * GB) !== m.budgetBytes) lines.push(`From the next start: ${bytes(next * GB)}.`)
  return lines
}

/**
 * Settings → Memory: Studio's model budget, how much memory the models it loads here may hold together. Fornax's pool
 * unloads the least recently used to stay within it. It takes its budget when Studio starts, so a change applies then.
 * A model larger than the budget can't be loaded here.
 */
export function MemorySettings() {
  const [m, setM] = useState<Memory | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [problem, setProblem] = useState<string | null>(null)

  useEffect(() => {
    memorySettings().then(got => {
      setM(got)
      setText(String(got.savedGb ?? got.budgetBytes / GB))
    }, (e: unknown) => setFailure(e instanceof Error ? e.message : String(e)))
  }, [])

  const save = (gb: number | null) => {
    setProblem(null)
    saveBudget(gb).then(got => {
      setM(got)
      setText(String(got.savedGb ?? got.defaultGb))
    }, (e: unknown) => setProblem(e instanceof Error ? e.message : String(e)))
  }

  if (failure) return <p className="desk-text-small desk-text-muted">Studio&apos;s backend can&apos;t say its model budget: {failure}</p>
  if (!m) return <p className="desk-text-small desk-text-muted">Reading…</p>
  const fixed = m.source === 'property' || m.source === 'environment'
  const gb = typedBudget(text)
  return (
    <div className="studio-memory-settings">
      {budgetWords(m).map(line => <p key={line} className="desk-text-small">{line}</p>)}
      <TextField
        label="Model budget, in GB"
        inputMode="decimal"
        value={text}
        disabled={fixed}
        onChange={e => setText(e.target.value)}
        help={`How much memory the models loaded here may hold together; Fornax unloads the least recently used to stay within it. A model larger than it can't be loaded. Applies when Studio next starts. Default ${m.defaultGb} GB.`}
        error={problem ?? (text.trim() !== '' && gb == null ? 'A number of GB above 0' : undefined)}
      />
      <div className="studio-get-token-actions">
        <Button size="small" disabled={fixed || gb == null || gb === m.savedGb} onClick={() => gb != null && save(gb)}>Save</Button>
        {m.savedGb != null && <Button size="small" intent="quiet" disabled={fixed} onClick={() => save(null)}>Use the default</Button>}
      </div>
    </div>
  )
}
