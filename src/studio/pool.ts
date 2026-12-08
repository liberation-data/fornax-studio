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

/** What Unload All unloads: not what is in use (the backend wouldn't), nor what is being unloaded already. */
export const unloadable = (status: Status | null, pending: ReadonlySet<string>): Model[] =>
  loadedModels(status).filter(m => !m.inUse && !pending.has(m.id))

export interface Pool {
  readonly state: 'down' | 'loaded' | 'idle'
  readonly text: string
}

/**
 * What Fornax holds, in a few words: the models loaded and their memory, or that the backend is down. `onServer` says
 * they are a server's.
 */
export function pool(problem: string | null, loaded: number, loadedBytes: number | undefined, onServer = false): Pool {
  if (problem) return { state: 'down', text: 'Fornax backend not answering' }
  const where = onServer ? ' on the server' : ''
  return loaded ? { state: 'loaded', text: `${loaded} loaded${where} · ${bytes(loadedBytes)}` } : { state: 'idle', text: `Nothing loaded${where}` }
}

/**
 * What the status widget says Fornax holds: with a server, its loaded models and their size (unknown if the server
 * doesn't size one of them, as -1), or that its models couldn't be listed; else this computer's pool.
 */
export function heldPool(problem: string | null, status: Status | null): Pool {
  if (!problem && status?.problem) return { state: 'down', text: 'Couldn\'t list the server\'s models' }
  const held = heldModels(status)
  return status?.server
    ? pool(problem, held.length, held.some(m => m.sizeBytes < 0) ? undefined : held.reduce((n, m) => n + m.sizeBytes, 0), true)
    : pool(problem, held.length, status?.loadedBytes)
}

/** The GPU memory the whole machine is using, in a few words; null where the driver doesn't tell. A card may have both kinds. */
export function gpuText(gpu: readonly GpuMemory[]): string | null {
  const sum = (pick: (g: GpuMemory) => number | null) => gpu.reduce((n, g) => n + (pick(g) ?? 0), 0)
  const total = sum(g => g.vramTotal) + sum(g => g.gttTotal)
  return total ? `GPU memory ${bytes(sum(g => g.vramUsed) + sum(g => g.gttUsed))} of ${bytes(total)}` : null
}
