/**
 * Picking a community fine-tune's parts for a catalogue set (fornax4j#890 b), on the set's anatomy (fornax-studio#290).
 * The backend's plan (POST /api/models/finetune/plan) reads the repo and says which of its files can stand for each part;
 * Studio only asks again with the person's choices, and pulls what the plan says to.
 */
import type { Anatomy, AnatomyChoice, AnatomyPart } from './anatomyLayout'
import { bytes } from './format'
import type { GetModelsMode } from './modelDownloads'

/** What is asked of the plan: the base set, the fine-tune's repo, its variant once chosen, and the parts kept from the base. */
export interface FinetuneAsk {
  readonly base: string
  readonly repo: string
  readonly variant: string | null
  readonly keep: readonly string[]
}

/**
 * Whether a model's anatomy offers "Use a fine-tune…": a catalogue set, not a fine-tune of one, and only where Get models
 * is on, since its Pull is a download (not hosted, nor on a server that manages its own models; not while that is unknown).
 */
export const offersFinetune = (a: Pick<Anatomy, 'form' | 'base'>, mode: GetModelsMode | null): boolean =>
  a.form === 'set' && a.base === null && mode !== null && 'on' in mode

/** The choice that keeps the base set's own file for a part. */
export const BASE_CHOICE = '@base'

/** A choice's value in a part's radio list: the variant it is, or its file where the plan names no variant. */
export const choiceValue = (c: Pick<AnatomyChoice, 'variant' | 'file'>): string => c.variant ?? c.file

/** A part's radio list in a plan: each file the repo has for it (one that doesn't fit can't be chosen, and says why), then the base set's. */
export function choiceOptions(part: Pick<AnatomyPart, 'choices' | 'chosen'>, baseSet: string): { value: string; label: string; description: string; disabled?: boolean }[] {
  // a file no variant names alone can't be asked for, unless the plan has chosen it already or it is the part's only
  // file, which the plan takes whatever the variant (so a kept part's can be taken again: kept, the plan chooses none)
  const pickable = (c: AnatomyChoice) => c.fits && (c.variant != null || c.file === part.chosen || part.choices?.length === 1)
  const files = (part.choices ?? []).map(c => ({
    value: choiceValue(c),
    label: c.precision ?? c.file.split('/').pop() ?? c.file,
    description: !c.fits ? c.why ?? 'Doesn’t fit the base set'
      : [c.file.split('/').pop(), c.sizeBytes != null ? bytes(c.sizeBytes) : null, pickable(c) ? null : 'no variant names it alone, so it can’t be picked here'].filter(Boolean).join(' · '),
    ...(pickable(c) ? {} : { disabled: true }),
  }))
  return [...files, { value: BASE_CHOICE, label: 'The base set’s', description: `Keeps ${baseSet}’s own file` }]
}

/**
 * Which of a part's choices is chosen: the base set's where it is kept; else the file of the variant asked for, which the
 * plan for that ask chooses (so the choice shows while that plan is read); else the base set's where the plan takes it
 * from the base set having chosen none of the repo's; else the plan's chosen file; else none yet.
 */
export function chosenValue(part: Pick<AnatomyPart, 'id' | 'choices' | 'chosen' | 'from'>, keep: readonly string[], variant: string | null = null): string | null {
  if (keep.includes(part.id)) return BASE_CHOICE
  const asked = variant ? (part.choices ?? []).find(x => x.variant === variant) : undefined
  if (asked) return choiceValue(asked)
  const c = (part.choices ?? []).find(x => x.file === part.chosen)
  if (!c && part.from === 'base') return BASE_CHOICE
  return c ? choiceValue(c) : null
}

/**
 * What to ask next when a part's choice changes: keep the base set's file, or take the repo's again, with that variant for
 * every part not kept. A file no variant names (a part's only one) is taken whatever the variant, so the variant stays.
 */
export function choose(ask: FinetuneAsk, part: Pick<AnatomyPart, 'id' | 'choices'>, value: string): FinetuneAsk {
  if (value === BASE_CHOICE) return { ...ask, keep: ask.keep.includes(part.id) ? ask.keep : [...ask.keep, part.id] }
  const variant = (part.choices ?? []).find(c => choiceValue(c) === value)?.variant
  return { ...ask, ...(variant ? { variant } : {}), keep: ask.keep.filter(k => k !== part.id) }
}

/**
 * A refused plan's words. The backend's message is written for its command line (a column-aligned list of the parts, a
 * `--keep` flag, the reference to type), and here the parts' notes already list the files and the base set's choice, so
 * each known reason says what to do in the window; another says the backend's message.
 */
export function refusalWords(refusal: NonNullable<Anatomy['refusal']>, repo: string, baseSet: string): string {
  switch (refusal.reason) {
    case 'NO_VARIANT':
      return `None of ${repo}’s files is the variant asked for. Choose a file in a part’s note below.`
    case 'SEVERAL_VARIANTS':
      return `${repo} has more than one file for a part, and Studio can’t tell which to take. Choose one in that part’s note below.`
    case 'MISFIT':
      return `A file of ${repo} doesn’t fit in place of ${baseSet}’s: its part’s note below says why. Choose another, or the base set’s.`
    case 'NO_PARTS':
      return `${repo} has no file that can stand in for a part of ${baseSet}.`
    default:
      return refusal.message
  }
}

/** A repo as typed: owner/name, or its Hugging Face page; null when it is neither. */
export function repoOf(typed: string): string | null {
  const t = typed.trim().replace(/^https?:\/\/(www\.)?huggingface\.co\//, '').replace(/\/(tree|blob)\/.*$/, '').replace(/\/+$/, '')
  return /^[\w.-]+\/[\w.-]+$/.test(t) ? t : null
}
