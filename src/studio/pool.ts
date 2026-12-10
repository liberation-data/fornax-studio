import type { GpuMemory, Model, Status } from './api'
import { bytes } from './format'

/**
 * What Fornax holds on this computer. A stub holds nothing, so only the real ones count; with a server, the models
 * listed are the server's, and nothing is loaded here.
 */
export const loadedModels = (status: Status | null): Model[] =>
  status?.server ? [] : status?.models.filter(m => m.loaded && !m.stub) ?? []

/**
 * What Fornax holds where Studio's models run, for the status widget: with a server, the models loaded there (by Studio
 * or any other client), as the Models window lists them; else this computer's.
 */
export const heldModels = (status: Status | null): Model[] =>
  status?.server ? status.models.filter(m => m.loaded) : loadedModels(status)

/**
 * What Unload All unloads: not what is in use (the backend wouldn't), nor what is being unloaded already, nor what is
 * pinned, which is unloaded only from its own row once the person has said so (#97).
 */
export const unloadable = (status: Status | null, pending: ReadonlySet<string>): Model[] =>
  loadedModels(status).filter(m => !m.inUse && !m.pinned && !pending.has(m.id))

export interface Pool {
  readonly state: 'down' | 'loaded' | 'idle'
  /** The title: what is held, short enough for Desk's widget width. */
  readonly text: string
  /** Where it is held, under the title, when that isn't this computer: "On the server". */
  readonly where?: string
  /** More about the figure, for a tooltip: with a server, the size of the files beside what they hold in memory. */
  readonly detail?: string
}

/**
 * What Fornax holds, in a few words: the models loaded and their memory, or that the backend is down. `onServer` says
 * they are a server's; `estimate`, that the figure is in part their files' size, for a server that doesn't say what
 * they hold.
 */
export function pool(problem: string | null, loaded: number, loadedBytes: number | undefined, onServer = false, estimate = false): Pool {
  if (problem) return { state: 'down', text: 'Fornax backend not answering' }
  const where = onServer ? { where: 'On the server' } : {}
  const about = estimate && loadedBytes !== undefined ? 'about ' : ''
  return loaded ? { state: 'loaded', text: `${loaded} loaded · ${about}${bytes(loadedBytes)}`, ...where } : { state: 'idle', text: 'Nothing loaded', ...where }
}

/** A sum of sizes, or undefined if one isn't known (-1). */
const total = (sizes: readonly number[]): number | undefined => (sizes.some(n => n < 0) ? undefined : sizes.reduce((n, m) => n + m, 0))

/**
 * What the status widget says Fornax holds: with a server, its loaded models and what they hold of its memory, KV cache
 * included (their files' size for one the server doesn't say, as an estimate; unknown if it doesn't size one either),
 * or that its models couldn't be listed; else this computer's pool.
 */
export function heldPool(problem: string | null, status: Status | null): Pool {
  if (!problem && status?.problem) return { state: 'down', text: 'Couldn\'t list the server\'s models' }
  const held = heldModels(status)
  if (!status?.server) return pool(problem, held.length, status?.loadedBytes)
  const said = (m: Model) => (m.residentBytes ?? 0) > 0
  const memory = total(held.map(m => (said(m) ? m.residentBytes ?? 0 : m.sizeBytes)))
  const files = total(held.map(m => m.sizeBytes))
  const shown = pool(problem, held.length, memory, true, !held.every(said))
  return shown.state === 'loaded' && held.some(said) && files !== undefined ? { ...shown, detail: `Files on disk: ${bytes(files)}` } : shown
}

/** The GPU memory the whole machine is using, in a few words, short enough for Desk's widget card on one line (fornax-studio#167); null where the driver doesn't tell. A card may have both kinds. */
export function gpuText(gpu: readonly GpuMemory[]): string | null {
  const sum = (pick: (g: GpuMemory) => number | null) => gpu.reduce((n, g) => n + (pick(g) ?? 0), 0)
  const total = sum(g => g.vramTotal) + sum(g => g.gttTotal)
  return total ? `GPU ${bytes(sum(g => g.vramUsed) + sum(g => g.gttUsed))} of ${bytes(total)}` : null
}
