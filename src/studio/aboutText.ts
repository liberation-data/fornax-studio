import type { AboutFact, AboutSection } from '@liberation-data/desk/react'
import { bytes } from './format'
import { pool } from './pool'

/** What about.cjs reads: null for anything that could not be. */
export interface AboutFacts {
  readonly studio: string | null
  readonly packaged: boolean
  readonly electron: string | null
  readonly chromium: string | null
  readonly node: string | null
  readonly system: string | null
  readonly displayGpu: string | null
  readonly displayGpuDriver: string | null
  readonly answering: boolean
  readonly java: string | null
  readonly libraries: string | null
  readonly stubs: readonly string[]
  readonly models: string | null
  readonly modelsBytes: number | null
  readonly fornax: string | null
  readonly fornaxCommit: string | null
  readonly engines: readonly { readonly name: string; readonly version: string | null }[]
  readonly backend: string | null
  /** What models run on, as the backend says: this computer's devices, or the server's where models run there. */
  readonly devices: readonly AboutDevice[]
  readonly devicesOnServer: boolean
  /** Whether ROCm is on this machine, whatever the engines are built for. */
  readonly rocm: boolean
  readonly logs: string | null
  readonly outputs: string | null
}

/** A device models run on: its type (`cpu`, `gpu`, `integrated_gpu`, `accelerator`, `other`) and one line for people. */
export interface AboutDevice {
  readonly type: string | null
  readonly label: string
}

/** The app's name, as people read it. The internal one, "Fornax Studio", stays (main.cjs, package.json): it names the
 * install and settings folders, so they don't move. */
export const STUDIO_NAME = 'Fornax4j Studio'
export const UNKNOWN = 'unknown'

/** What the Display GPU row is: the GPU this app's windows draw with, which may not be the one models run on (fornax-studio#163). */
export const DISPLAY_GPU_NOTE = 'What this window draws with, which may not be what models run on.'
/** The note on Models run on, where they run on a server. */
export const ON_SERVER_NOTE = 'On the Fornax4j server models run on'

/**
 * What models run on, for About: the GPUs, where there are any, as llama.cpp would use them; else the CPU; else what
 * there is. Unknown where the backend doesn't say (one from before it did, or not yet).
 */
export function modelsRunOn(devices: readonly AboutDevice[]): string {
  const gpus = devices.filter(d => d.type === 'gpu' || d.type === 'integrated_gpu')
  const cpus = devices.filter(d => d.type === 'cpu')
  const shown = gpus.length ? gpus : cpus.length ? cpus : devices
  return shown.length ? shown.map(d => d.label).join('; ') : UNKNOWN
}
const or = (value: string | null | undefined) => value ?? UNKNOWN
/** The engines Studio ships, shown as unknown when the backend doesn't say them (one from before it did). */
const ENGINES = ['llama.cpp', 'stable-diffusion.cpp', 'acestep.cpp', 'yue2.cpp', 'whisper.cpp']

export const ROCM_GUIDE = 'https://fornax4j.org/docs/platforms/#linux-amd-with-rocm'
const fact = (name: string, value: string, note?: string, link?: AboutFact['link']): AboutFact => ({ name, value, ...(note ? { note } : {}), ...(link ? { link } : {}) })

/**
 * Whether a path still says whose machine this is. about.cjs shortens the home folder to ~, so one that says /home/me
 * (or /Users/me, /var/home/me) is some other home, or one it could not see as this one's: shown, but not copied.
 */
export const revealsHome = (path: string): boolean => /(^|\/)(home|Users)\/[^/]/.test(path)
const pathFact = (name: string, value: string, note?: string): AboutFact => ({ ...fact(name, value, note), ...(revealsHome(value) ? { copy: false } : {}) })

/**
 * What is running, as Desk's About shows it, and its Copy copies, for a bug report. Every fact is always there, so a
 * report shows what could not be read. Notes are shown and never copied.
 */
export function aboutSections(f: AboutFacts): readonly AboutSection[] {
  const engines = f.engines.length ? f.engines : ENGINES.map(name => ({ name, version: null }))
  const onVulkan = f.answering && f.backend === 'Vulkan'
  const engine = f.answering ? `${or(f.backend)}${f.stubs.length ? `, stubs: ${f.stubs.join(', ')}` : ''}` : 'not answering'
  return [
    { facts: [
      ...(onVulkan && f.rocm
        ? [fact('GPU engine', engine, 'ROCm is installed too. It is faster for long video, with engines built for it.', { label: 'Fornax4j on ROCm', url: ROCM_GUIDE })]
        : [fact('GPU engine', engine)]),
      fact('Models run on', modelsRunOn(f.devices), f.devicesOnServer ? ON_SERVER_NOTE : undefined),
      pathFact('Native libraries', or(f.libraries)),
    ] },
    { title: 'Components', facts: [
      fact(STUDIO_NAME, `${or(f.studio)}${f.packaged ? '' : ' (not packaged)'}`),
      fact('Fornax4j', f.fornaxCommit ? `${or(f.fornax)} (${f.fornaxCommit})` : `${or(f.fornax)}, commit ${UNKNOWN}`),
      ...engines.map(e => fact(e.name, or(e.version))),
      fact('Java', or(f.java)),
      fact('Electron', `${or(f.electron)}, Chromium ${or(f.chromium)}, Node ${or(f.node)}`),
    ] },
    { title: 'This machine', facts: [
      fact('System', or(f.system)),
      fact('Display GPU', `${or(f.displayGpu)}, driver ${or(f.displayGpuDriver)}`, DISPLAY_GPU_NOTE),
      pathFact('Models', `${or(f.models)} (${f.modelsBytes == null ? `size ${UNKNOWN}` : bytes(f.modelsBytes)})`, 'The Hugging Face cache, which other programs share'),
      pathFact('Outputs', or(f.outputs)),
      pathFact('Logs', or(f.logs)),
    ] },
  ]
}

/** What is running in a few words, for the window's title: the app and its version, and the engine's when it is known.
 * And that the backend is down: the Memory widget says it, but is behind the windows, and not there at all on a small desk. */
export const shortAbout = (f: AboutFacts | null, problem: string | null = null): string =>
  `${STUDIO_NAME}${f?.studio ? ` ${f.studio}` : ''}${f?.fornax ? ` · Fornax4j ${f.fornax}` : ''}${problem ? ` · ${pool(problem, 0, 0).text}` : ''}`
