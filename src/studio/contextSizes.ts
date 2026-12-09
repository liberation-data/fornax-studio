import type { ContextEstimate, Model } from './api'
import { bytes } from './format'

/** The common sizes offered besides the model's default and its most: 8K, 32K and 128K, each where the model's window holds it. */
export const COMMON_SIZES: readonly number[] = [8192, 32768, 131072]

/** Whether a load or pin of the model offers its context sizes: one that takes a size, and says what a load gives it. */
export const offersContext = (m: Pick<Model, 'takesContext' | 'contextLength'>): boolean =>
  m.takesContext === true && m.contextLength != null && m.contextLength > 0

/**
 * The sizes a load of the model offers, smallest first: what a load without a size gives it (its default), the common sizes
 * below its window, and its window, the most it was trained for. Without a known window, the default and every common size, as the server refuses one past the window and says how far it goes.
 */
export function contextChoices(m: Pick<Model, 'contextLength' | 'maxContextLength'>): number[] {
  const max = m.maxContextLength != null && m.maxContextLength > 0 ? m.maxContextLength : null
  const sizes = new Set<number>()
  if (m.contextLength != null && m.contextLength > 0) sizes.add(m.contextLength)
  for (const n of COMMON_SIZES) if (max === null || n < max) sizes.add(n)
  if (max !== null) sizes.add(max)
  return [...sizes].sort((a, b) => a - b)
}

/** A context size as Studio says it: 8K, 40K, 1M; one that isn't a whole K in tokens (40,000 tokens). */
export function tokensWords(n: number): string {
  if (n >= 1 << 20 && n % (1 << 20) === 0) return `${n / (1 << 20)}M`
  if (n % 1024 === 0) return `${n / 1024}K`
  return `${n.toLocaleString('en-US')} tokens`
}

/** A loaded model's context, for its detail in Models: "Context 32K of 40K", "Context 32K" where its window isn't known; null when its size isn't. */
export function contextWords(m: Pick<Model, 'contextLength' | 'maxContextLength'>): string | null {
  if (m.contextLength == null || m.contextLength <= 0) return null
  const max = m.maxContextLength != null && m.maxContextLength > 0 ? ` of ${tokensWords(m.maxContextLength)}` : ''
  return `Context ${tokensWords(m.contextLength)}${max}`
}

/** A size's name in the picker: its size, and which it is (the default, the model's most). */
export function choiceLabel(n: number, m: Pick<Model, 'contextLength' | 'maxContextLength'>): string {
  const marks = [n === m.contextLength ? 'default' : null, n === m.maxContextLength ? 'the model’s most' : null].filter(Boolean)
  return marks.length ? `${tokensWords(n)} (${marks.join(', ')})` : tokensWords(n)
}

/**
 * What a size would take, for its line in the picker, and why it can't be chosen where it won't fit; while the estimate is
 * read, or where it couldn't be, it says so, and the size may still be chosen: the load says whether it fits. What is
 * left is of the model budget (Studio's, or on a server the server's), never the machine's free memory, so it says so;
 * a size within what is left that won't fit is held back by the machine's memory, and says that instead.
 */
export function estimateWords(e: ContextEstimate | undefined | null, onServer = false): { words: string; disabled: boolean } {
  if (e == null) return { words: '', disabled: false }
  const needs = e.memoryBytes >= 0 ? bytes(e.memoryBytes) : null
  const budget = e.budgetBytes > 0 ? `${bytes(e.budgetBytes)} model budget` : 'model budget'
  if (e.fits) {
    const left = `${bytes(e.availableBytes)} left of the ${budget}`
    return { words: needs ? `About ${needs}; ${left}` : left, disabled: false }
  }
  if (e.reason === 'context_too_large') return { words: 'Longer than the model was trained for', disabled: true }
  if (e.reason === 'pin_cap_exceeded') {
    // Where the server doesn't say its cap, what is left for pins isn't known: the memory free isn't it.
    const left = e.pinCapBytes != null ? `${bytes(Math.max(0, e.pinCapBytes - (e.pinnedBytes ?? 0)))} left for pins` : null
    return { words: `Over the pin cap${needs ? `: needs about ${needs}` : ''}${left ? `${needs ? ',' : ':'} ${left}` : ''}`, disabled: true }
  }
  const whose = onServer ? 'the server’s' : 'Studio’s'
  // Within what is left of the budget: the load would leave the machine under its floor of free memory, not the budget.
  if (needs && e.memoryBytes <= e.availableBytes)
    return { words: `Won’t fit: needs about ${needs}, within ${whose} ${budget}, but the machine hasn’t the memory free`, disabled: true }
  // Studio's budget is set in Settings → Memory, so a size it holds back says where; a server's isn't Studio's to set.
  const where = onServer ? '' : ` ${MEMORY_SETTING}`
  // More than the whole budget: what is loaded doesn't matter, so only the budget is said.
  if (needs && e.budgetBytes > 0 && e.memoryBytes > e.budgetBytes)
    return { words: overWords(needs, e.budgetBytes, `${whose} ${budget}`) + where, disabled: true }
  const left = `${bytes(e.availableBytes)} left of ${whose} ${budget}`
  return { words: (needs ? overWords(needs, e.availableBytes, `the ${left}`, left) : `Won’t fit: ${left}`) + where, disabled: true }
}

/** Where Studio's model budget is set, as a size it holds back points to it. */
export const MEMORY_SETTING = '(Settings → Memory)'

/**
 * A need over a limit; where the need rounds to the limit, "about" would say it needs no more than it is held to, so it
 * needs just over it.
 */
const overWords = (needs: string, limitBytes: number, limit: string, beside = `over ${limit}`) =>
  needs === bytes(limitBytes) ? `Won’t fit: needs just over ${limit}` : `Won’t fit: needs about ${needs}, ${beside}`

/** The code a server's refusal of a prompt longer than the model's context carries (OpenAI's), in Studio's chat error. */
export const CONTEXT_FULL = 'context_length_exceeded'

/**
 * What the chat says of a prompt longer than the model's context, with the size it has where it is known, and the remedy:
 * a larger context where the model offers one, else a shorter conversation.
 */
export function tooLongWords(name: string, context: number | null, larger: boolean): string {
  const has = context != null && context > 0 ? `’s ${tokensWords(context)} context` : '’s context'
  return larger
    ? `Too long for ${name}${has}. Load it with a larger context in Models.`
    : `Too long for ${name}${has}. Clear the conversation, or send less.`
}

/** The size to start on when a larger context is asked for: the smallest offered above the one that was too small. */
export function largerChoice(sizes: readonly number[], above: number | null): number | null {
  if (above == null) return null
  return sizes.find(n => n > above) ?? null
}

/**
 * A size's estimate as the action weighs it: a pin by whether a pin would be let in (the server's pin cap too), where the
 * estimate says so; a load, or a pin weighed by a backend older than that, by whether a load would.
 */
export function weighedFor(e: ContextEstimate, action: 'load' | 'pin'): ContextEstimate {
  return action === 'pin' && e.pinFits != null ? { ...e, fits: e.pinFits, reason: e.pinReason ?? null } : e
}

/**
 * The size to have chosen once the sizes are weighed: the one chosen where it fits (or isn't known not to), else the
 * largest smaller one that fits, else none, so a size that won't fit is never left chosen.
 */
export function fittingChoice(chosen: number | null, sizes: readonly number[], estimates: ReadonlyMap<number, ContextEstimate>): number | null {
  const fits = (n: number) => !estimateWords(estimates.get(n)).disabled
  if (chosen === null || fits(chosen)) return chosen
  return sizes.filter(n => n < chosen && fits(n)).at(-1) ?? null
}
