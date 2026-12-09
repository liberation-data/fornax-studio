'use client'

import { Button, RadioGroup, Sheet } from '@liberation-data/desk/react'
import type { RadioOption } from '@liberation-data/desk/react'
import { useEffect, useMemo, useState } from 'react'
import { estimateContexts } from './api'
import type { ContextEstimate, Model } from './api'
import { choiceLabel, contextChoices, estimateWords, fittingChoice, largerChoice, weighedFor } from './contextSizes'

/** What the sheet does with the size chosen: load the model with it, or pin it, loading it with it. */
export type ContextAction = 'load' | 'pin'

export interface ContextSheetProps {
  readonly model: Model
  readonly action: ContextAction
  /** Called with the size chosen; the sheet is closed by its caller. */
  readonly onChoose: (contextLength: number) => void
  readonly onCancel: () => void
  /** A context that was too small (a chat's prompt was longer): the sheet starts on the smallest size above it. */
  readonly above?: number | null
  /** How long the model stays loaded unused once loaded, unpinned (idleSpan), said by Load; null to say nothing of it. */
  readonly idle?: string | null
  /** Whether models run on a server, whose model budget the sizes are weighed against, not Studio's. */
  readonly onServer?: boolean
  /** How the sizes are weighed: the backend's estimate, but in tests. */
  readonly estimate?: (id: string, sizes: readonly number[], signal: AbortSignal) => Promise<ContextEstimate[]>
}

/**
 * Load or Pin, for a model that takes a context size: the sizes it offers (its default, the common ones under its window,
 * and its window), each with what it would take of the memory now and whether it fits. A size that won't fit can't be
 * chosen, and says why; while the sizes are weighed, or if they couldn't be, any may be, as the load says whether it fits.
 * The default is chosen to start with, so Return loads as Load did before (or, asked for one larger than a size that was
 * too small, the smallest above it); where the estimate says it won't fit, the
 * largest smaller size that does (but none at or below the size that was too small), else none.
 */
export function ContextSheet({ model, action, onChoose, onCancel, above = null, idle = null, onServer = false, estimate = estimateContexts }: ContextSheetProps) {
  const sizes = useMemo(() => contextChoices(model), [model.contextLength, model.maxContextLength])
  const [chosen, setChosen] = useState<number | null>(largerChoice(sizes, above) ?? model.contextLength ?? sizes[0] ?? null)
  const [estimates, setEstimates] = useState<ReadonlyMap<number, ContextEstimate> | null>(null)
  const [failure, setFailure] = useState<string | null>(null)

  const key = sizes.join(',')
  useEffect(() => {
    const ask = new AbortController()
    setEstimates(null)
    setFailure(null)
    estimate(model.id, sizes, ask.signal).then(
      all => {
        if (ask.signal.aborted) return
        const weighed = new Map(all.map(e => [e.contextLength, weighedFor(e, action)]))
        setEstimates(weighed)
        // Asked for a larger one, the size that was too small (or one below it) is never fallen back to: it would fail again.
        setChosen(c => {
          const fitting = fittingChoice(c, sizes, weighed)
          return above != null && fitting != null && fitting <= above ? null : fitting
        })
      },
      (e: unknown) => { if (!ask.signal.aborted) setFailure(e instanceof Error ? e.message : String(e)) },
    )
    return () => ask.abort()
  }, [model.id, key])

  const options = contextOptions(model, sizes, estimates, failure !== null, onServer)
  // A size chosen that isn't offered (the model's default moved) or won't fit isn't loaded by Return.
  const chosenOption = chosen === null ? undefined : options.find(o => o.value === String(chosen))
  const chosenFits = chosenOption !== undefined && !chosenOption.disabled
  const verb = action === 'pin' ? 'Pin' : 'Load'

  return (
    <Sheet
      open
      onDismiss={onCancel}
      title={`${verb} ${model.name}`}
      description={action === 'pin'
        ? 'The context it is pinned with: it is kept loaded with it, and loaded with it again.'
        : `The context it is loaded with: the most a conversation with it holds. A longer one takes more memory.${idle ? ` It unloads after ${idle}; pin it to keep it loaded.` : ''}`}
      actions={<>
        <Button onClick={onCancel}>Cancel</Button>
        <Button intent="default" disabled={!chosenFits} onClick={() => chosen !== null && onChoose(chosen)}>{verb}</Button>
      </>}
    >
      <RadioGroup label="Context size" options={options} value={chosen === null ? null : String(chosen)} onChange={v => setChosen(Number(v))} />
      {failure && <p className="desk-text-caption studio-failure" role="alert">Couldn’t weigh the sizes: {failure}</p>}
    </Sheet>
  )
}

/**
 * The picker's sizes: each named (choiceLabel) and described by what it would take (estimateWords), disabled where it
 * won't fit; "Weighing…" while the estimates are read, and nothing said where they couldn't be.
 */
export function contextOptions(model: Pick<Model, 'contextLength' | 'maxContextLength'>, sizes: readonly number[],
  estimates: ReadonlyMap<number, ContextEstimate> | null, failed: boolean, onServer = false): RadioOption<string>[] {
  return sizes.map(n => {
    const { words, disabled } = estimateWords(estimates?.get(n), onServer)
    return { value: String(n), label: choiceLabel(n, model), description: words || (estimates || failed ? '' : 'Weighing…'), disabled }
  })
}
