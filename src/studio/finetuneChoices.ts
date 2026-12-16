/**
 * Picking a community fine-tune's parts for a catalogue set (fornax4j#890 b), on the set's anatomy (fornax-studio#290).
 * The backend's plan (POST /api/models/finetune/plan) reads the repo and says which of its files can stand for each part;
 * Studio only asks again with the person's choices, and pulls what the plan says to.
 */
import { fileName } from './anatomyLayout'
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

/** A file of the repo's for a part that can't be used in its place, and why: folded under the part's choices. */
export interface RefusedChoice { readonly file: string; readonly label: string; readonly why: string }

/** A part's choices in a plan: the radio list, and the files folded away beneath it as unusable. */
export interface PartChoices {
  readonly options: { value: string; label: string; description: string; disabled?: boolean }[]
  readonly refused: readonly RefusedChoice[]
}

/**
 * A part's choices in a plan (fornax-studio#296): the repo's files that can be chosen for it, then the base set's, as the
 * radio list; the rest (a file that doesn't fit, one no variant names alone) folded away with why, so the useful choices
 * aren't buried. The one now chosen stays in the list even so, held back with why, so the list always shows the choice.
 */
export function choiceOptions(part: Pick<AnatomyPart, 'choices' | 'chosen'>, baseSet: string, selected: string | null = null): PartChoices {
  // a file no variant names alone can't be asked for, unless the plan has chosen it already or it is the part's only
  // file, which the plan takes whatever the variant (so a kept part's can be taken again: kept, the plan chooses none)
  const pickable = (c: AnatomyChoice) => c.fits && (c.variant != null || c.file === part.chosen || part.choices?.length === 1)
  // a line of its own, so in sentence case: the backend's reasons are written to follow a file's name on its command line
  const why = (c: AnatomyChoice) => sentence(!c.fits ? c.why ?? 'doesn’t fit the base set' : 'no variant names it alone, so it can’t be picked here')
  const label = (c: AnatomyChoice) => c.precision ?? fileName(c.file) ?? c.file
  const all = part.choices ?? []
  const listed = all.filter(c => pickable(c) || choiceValue(c) === selected)
  const options = listed.map(c => ({
    value: choiceValue(c),
    label: label(c),
    description: pickable(c) ? [fileName(c.file), c.sizeBytes != null ? bytes(c.sizeBytes) : null].filter(Boolean).join(' · ') : why(c),
    ...(pickable(c) ? {} : { disabled: true }),
  }))
  return {
    options: [...options, { value: BASE_CHOICE, label: 'The base set’s', description: `Keeps ${baseSet}’s own file` }],
    refused: all.filter(c => !listed.includes(c)).map(c => ({ file: c.file, label: label(c), why: why(c) })),
  }
}

const sentence = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)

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

/** A fine-tune the Hub lists for a set (GET /api/models/finetune/browse, fornax4j#977), shown before anything downloads. */
export interface FinetuneFound {
  readonly repo: string
  readonly downloads: number
  readonly likes: number
  readonly gated: boolean
  readonly license: string | null
}

/** What the sheet's field searches the Hub for: a pasted repo or page as its owner/name, else the words as typed. */
export const browseWords = (typed: string): string => repoOf(typed) ?? typed.trim()

/**
 * The result chosen, while the results shown still list it. A row chosen from the last results, while the next words were
 * searched, is gone once their answer lists it no more, and is neither shown chosen nor read unseen.
 */
export const stillListed = (chosen: string | null, shown: readonly Pick<FinetuneFound, 'repo'>[]): string | null =>
  chosen !== null && shown.some(f => f.repo === chosen) ? chosen : null

/** The repo Read its parts reads: the result chosen, else the repo the field holds; none while it holds only words. */
export const repoToRead = (typed: string, chosen: string | null): string | null => chosen ?? repoOf(typed)

const COUNT = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })

/** A count of downloads or likes, short enough for a column: 950, 1.2K, 3.4M. */
export const countWords = (n: number): string => COUNT.format(n)

/** What a result says under its name: the licence its card states, or that it states none, and whether it is gated. */
export const termsWords = (f: Pick<FinetuneFound, 'license' | 'gated'>): string =>
  `${f.license ? `Licence: ${f.license}` : 'No licence stated'}${f.gated ? ' · Gated' : ''}`

/** What the sheet says under its results: how they are ordered (and what a gated one needs), or why there are none. */
export const browseSummary = (found: readonly Pick<FinetuneFound, 'gated'>[], words: string, set: string): string =>
  found.length > 0 ? `Most downloaded first.${found.some(f => f.gated) ? ' A gated repo needs a Hugging Face token that can read it.' : ''}`
    : words ? `Hugging Face lists no fine-tune of ${set} that matches “${words}”.`
      : `Hugging Face lists no fine-tune of ${set} yet.`
