import type { GpuMemory, Model, Status } from './api'
import { bytes } from './format'

/**
 * What Fornax holds on this computer. A stub holds nothing, so only the real ones count; with a server, the models
 * listed are the server's, and nothing is loaded here.
 */
export const loadedModels = (status: Status | null): Model[] =>
  status?.server ? [] : status?.models.filter(m => m.loaded && !m.stub) ?? []

/** What Unload All unloads: not what is in use (the backend wouldn't), nor what is being unloaded already. */
export const unloadable = (status: Status | null, pending: ReadonlySet<string>): Model[] =>
  loadedModels(status).filter(m => !m.inUse && !pending.has(m.id))

export interface Pool {
  readonly state: 'down' | 'loaded' | 'idle'
  readonly text: string
}

/** What Fornax holds, in a few words: the models loaded and their memory, or that the backend is down. */
export function pool(problem: string | null, loaded: number, loadedBytes: number | undefined): Pool {
  if (problem) return { state: 'down', text: 'Fornax backend not answering' }
  return loaded ? { state: 'loaded', text: `${loaded} loaded · ${bytes(loadedBytes)}` } : { state: 'idle', text: 'Nothing loaded' }
}

/** The GPU memory the whole machine is using, in a few words; null where the driver doesn't tell. A card may have both kinds. */
export function gpuText(gpu: readonly GpuMemory[]): string | null {
  const sum = (pick: (g: GpuMemory) => number | null) => gpu.reduce((n, g) => n + (pick(g) ?? 0), 0)
  const total = sum(g => g.vramTotal) + sum(g => g.gttTotal)
  return total ? `GPU memory ${bytes(sum(g => g.vramUsed) + sum(g => g.gttUsed))} of ${bytes(total)}` : null
}
