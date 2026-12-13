'use client'

import { Button, TextField } from '@liberation-data/desk/react'
import { useEffect, useState } from 'react'
import { memorySettings, saveBudget } from './api'
import type { MemorySettings as Memory } from './api'
import { bytes } from './format'

const GB = 2 ** 30

/** A budget as typed, in GB: empty is Automatic (null); a number above 0; anything else is refused (undefined). */
export function typedBudget(text: string): number | null | undefined {
  if (text.trim() === '') return null
  const gb = Number(text.trim())
  // at least a byte, as the backend refuses a budget that truncates to none
  return Number.isFinite(gb) && Math.trunc(gb * GB) > 0 ? gb : undefined
}

/** The figure a field shows for a budget saved, in GB, as it was typed; empty for Automatic. */
export const budgetText = (savedGb: number | null): string => (savedGb == null ? '' : String(savedGb))

/** What the section says of the budget: the one in force and who chose it, and what the next start takes. */
export function budgetWords(m: Memory): string[] {
  const by = m.source === 'settings' ? ' (set here)' : m.source === 'machine' || m.source === 'default' ? ' (Automatic)' : ''
  const lines = [`Models loaded here may hold up to ${bytes(m.budgetBytes)} of memory now${by}.`]
  if (m.source === 'property' || m.source === 'environment') {
    const name = m.source === 'property' ? 'fornax.studio.budget' : 'FORNAX_STUDIO_BUDGET_GB'
    lines.push(`${name} sets it when Studio starts, and wins over the budget saved here.`)
    return lines
  }
  lines.push(`Automatic is ${bytes(m.automatic.bytes)}: ${m.automatic.reason}.`)
  // As the backend works out bytes from GB: truncated, so the saved budget in force is never told as another.
  const next = m.savedGb != null ? Math.trunc(m.savedGb * GB) : m.automatic.bytes
  if (next !== m.budgetBytes) lines.push(`From the next start: ${bytes(next)}${m.savedGb == null ? ' (Automatic)' : ''}.`)
  return lines
}

/**
 * Settings → Memory: Studio's model budget, how much memory the models it loads here may hold together. Fornax's pool
 * unloads the least recently used to stay within it. Left empty, it is Automatic: the machine's, as Fornax works it out.
 * The pool takes its budget when Studio starts, so a change applies then.
 */
export function MemorySettings() {
  const [m, setM] = useState<Memory | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [problem, setProblem] = useState<string | null>(null)

  useEffect(() => {
    memorySettings().then(got => {
      setM(got)
      setText(budgetText(got.savedGb))
    }, (e: unknown) => setFailure(e instanceof Error ? e.message : String(e)))
  }, [])

  const save = (gb: number | null) => {
    setProblem(null)
    saveBudget(gb).then(got => {
      setM(got)
      setText(budgetText(got.savedGb))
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
        placeholder={`Automatic (${bytes(m.automatic.bytes)})`}
        value={text}
        disabled={fixed}
        onChange={e => { setText(e.target.value); setProblem(null) }}
        help="How much memory the models loaded here may hold together; Fornax unloads the least recently used to stay within it. Leave it empty for Automatic. Applies when Studio next starts."
        error={problem ?? (gb === undefined ? 'A number of GB above 0, or empty for Automatic' : undefined)}
      />
      <div className="studio-actions">
        <Button size="small" intent="default" disabled={fixed || gb === undefined || gb === m.savedGb} onClick={() => gb !== undefined && save(gb)}>Save</Button>
      </div>
    </div>
  )
}
