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
  readonly gpu: string | null
  readonly gpuDriver: string | null
  /** Whether ROCm is on this machine, whatever the engines are built for. */
  readonly rocm: boolean
  readonly logs: string | null
  readonly outputs: string | null
}

/** The app's name, as people read it. The internal one, "Fornax Studio", stays (main.cjs, package.json): it names the
 * install and settings folders, so they don't move. */
export const STUDIO_NAME = 'Fornax4j Studio'
export const UNKNOWN = 'unknown'
const or = (value: string | null | undefined) => value ?? UNKNOWN
/** Fornax's engines, whose versions are unknown until the backend says them. */
const ENGINES = ['llama.cpp', 'stable-diffusion.cpp', 'acestep.cpp', 'yue2.cpp', 'whisper.cpp']

export interface Fact {
  readonly name: string
  readonly value: string
  /** What the person might want to know of it. Not in the copied text. */
  readonly note?: string
}
export interface Section {
  readonly title: string | null
  readonly facts: readonly Fact[]
}

export const ROCM_GUIDE = 'https://fornax4j.org/docs/platforms/#linux-amd-with-rocm'
const fact = (name: string, value: string, note?: string): Fact => ({ name, value, ...(note ? { note } : {}) })

/** The About window's facts. Every one is always there, so a bug report shows what could not be read. */
export function aboutSections(f: AboutFacts): readonly Section[] {
  const engines = f.engines.length ? f.engines : ENGINES.map(name => ({ name, version: null }))
  const onVulkan = f.answering && f.backend === 'Vulkan'
  return [
    { title: null, facts: [
      fact('GPU engine', f.answering ? `${or(f.backend)}${f.stubs.length ? `, stubs: ${f.stubs.join(', ')}` : ''}` : 'not answering',
        onVulkan && f.rocm ? 'ROCm is installed too. It is faster for long video, with engines built for it.' : undefined),
      fact('GPU', `${or(f.gpu)}, driver ${or(f.gpuDriver)}`),
      fact('Native libraries', or(f.libraries)),
    ] },
    { title: 'Components', facts: [
      fact(STUDIO_NAME, `${or(f.studio)}${f.packaged ? '' : ' (not packaged)'}`),
      fact('Fornax engine', f.fornaxCommit ? `${or(f.fornax)} (${f.fornaxCommit})` : `${or(f.fornax)}, commit ${UNKNOWN}`),
      ...engines.map(e => fact(e.name, or(e.version))),
      fact('Java', or(f.java)),
      fact('Electron', `${or(f.electron)}, Chromium ${or(f.chromium)}, Node ${or(f.node)}`),
    ] },
    { title: 'This machine', facts: [
      fact('System', or(f.system)),
      fact('Display GPU', `${or(f.displayGpu)}, driver ${or(f.displayGpuDriver)}`),
      fact('Models', `${or(f.models)} (${f.modelsBytes == null ? `size ${UNKNOWN}` : bytes(f.modelsBytes)})`, 'The Hugging Face cache, which other programs share'),
      fact('Outputs', or(f.outputs)),
      fact('Logs', or(f.logs)),
    ] },
  ]
}

/** All of it as text, for a bug report. */
export const aboutText = (f: AboutFacts): string =>
  aboutSections(f).flatMap(section => section.facts.map(({ name, value }) => `${name}: ${value}`)).join('\n')

/** What is running in a few words, for the window's title: the app and its version, and the engine's when it is known.
 * And that the backend is down: the Memory widget says it, but is behind the windows, and not there at all on a small desk. */
export const shortAbout = (f: AboutFacts | null, problem: string | null = null): string =>
  `${STUDIO_NAME}${f?.studio ? ` ${f.studio}` : ''}${f?.fornax ? ` · Fornax ${f.fornax}` : ''}${problem ? ` · ${pool(problem, 0, 0).text}` : ''}`
