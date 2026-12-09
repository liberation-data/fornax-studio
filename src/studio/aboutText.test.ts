import { aboutText } from '@liberation-data/desk/react'
import { describe, expect, it } from 'vitest'
import { aboutSections, DISPLAY_GPU_NOTE, modelsRunOn, ON_SERVER_NOTE, ROCM_GUIDE, revealsHome, shortAbout } from './aboutText'
import type { AboutFacts } from './aboutText'

const NONE: AboutFacts = {
  studio: null, packaged: true, electron: null, chromium: null, node: null, system: null, displayGpu: null, displayGpuDriver: null, answering: true,
  java: null, libraries: null, stubs: [], models: null, modelsBytes: null, fornax: null, fornaxCommit: null, engines: [], backend: null, devices: [],
  devicesOnServer: false, logs: null, outputs: null, rocm: false,
}
const SOME: AboutFacts = {
  ...NONE, studio: '0.2.1', fornax: '0.4.0', fornaxCommit: 'd955e5a', engines: [{ name: 'llama.cpp', version: 'b9000' }], backend: 'Vulkan',
  devices: [{ type: 'integrated_gpu', label: 'Radeon (Vulkan, RADV 26, 70 GB)' }, { type: 'cpu', label: 'Ryzen (CPU, 128 GB)' }], java: '25', models: '~/hub', modelsBytes: 2 * 1024 ** 3, logs: '/tmp/log',
}
const aboutRows = (f: AboutFacts) => aboutSections(f).flatMap(s => s.facts.map(x => [x.name, x.value] as const))
const engine = (f: AboutFacts) => aboutSections(f).flatMap(s => s.facts).find(x => x.name === 'GPU engine')
const note = (f: AboutFacts) => engine(f)?.note
const row = (f: AboutFacts, name: string) => aboutRows(f).find(([n]) => n === name)?.[1]

describe('about', () => {
  it('says unknown for everything it wasn\'t told, and leaves no line out', () => {
    for (const [name, value] of aboutRows(NONE)) expect(value, name).toContain('unknown')
    expect(aboutRows(NONE).map(([n]) => n)).toEqual(['GPU engine', 'Models run on', 'Native libraries', 'Fornax4j Studio', 'Fornax4j', 'llama.cpp',
      'stable-diffusion.cpp', 'acestep.cpp', 'yue2.cpp', 'whisper.cpp', 'Java', 'Electron', 'System', 'Display GPU', 'Models', 'Outputs', 'Logs'])
  })
  it('says what it was told', () => {
    expect(row(SOME, 'Fornax4j Studio')).toBe('0.2.1')
    expect(row(SOME, 'Fornax4j')).toBe('0.4.0 (d955e5a)')
    expect(row(SOME, 'llama.cpp')).toBe('b9000')
    expect(row(SOME, 'stable-diffusion.cpp')).toBeUndefined()
    expect(row(SOME, 'GPU engine')).toBe('Vulkan')
    expect(row(SOME, 'Models run on')).toBe('Radeon (Vulkan, RADV 26, 70 GB)')
    expect(row(SOME, 'Models')).toMatch(/^~\/hub \(2(\.\d+)? GB\)$/)
    expect(row({ ...SOME, packaged: false }, 'Fornax4j Studio')).toBe('0.2.1 (not packaged)')
    expect(row({ ...SOME, stubs: ['chat', 'song'] }, 'GPU engine')).toBe('Vulkan, stubs: chat, song')
    expect(row({ ...NONE, answering: false }, 'GPU engine')).toBe('not answering')
  })
  it('shows each engine the backend says it ships, as it says it, and the five Studio runs when it says none', () => {
    const engines = [{ name: 'llama.cpp', version: '22b9912 + 19 Fornax4j patches' }, { name: 'whisper.cpp', version: 'v1.9.6 + 12 Fornax4j patches' },
      { name: 'stems.cpp', version: 'v0.1.8 + 14 Fornax4j patches' }]
    const told = { ...SOME, engines }
    expect(aboutRows(told).filter(([n]) => n.endsWith('.cpp'))).toEqual(engines.map(e => [e.name, e.version]))
    expect(aboutRows({ ...SOME, engines: [] }).filter(([n]) => n.endsWith('.cpp'))).toEqual(
      ['llama.cpp', 'stable-diffusion.cpp', 'acestep.cpp', 'yue2.cpp', 'whisper.cpp'].map(n => [n, 'unknown']))
    expect(row({ ...SOME, fornaxCommit: null }, 'Fornax4j')).toBe('0.4.0, commit unknown')
  })
  it('is all of it, a line each, as Desk\'s About copies it', () => {
    const copied = aboutText({ name: 'Fornax4j Studio', version: '0.2.1' }, aboutSections(SOME)).split('\n').filter(line => line.includes(': '))
    expect(copied).toEqual(aboutRows(SOME).map(([n, v]) => `${n}: ${v}`))
  })
  it('says ROCm is there only on Vulkan, with the guide, and not in the copied text', () => {
    expect(note(SOME)).toBeUndefined()
    expect(note({ ...SOME, rocm: true })).toContain('ROCm is installed too')
    expect(engine({ ...SOME, rocm: true })?.link?.url).toBe(ROCM_GUIDE)
    expect(engine(SOME)?.link).toBeUndefined()
    expect(note({ ...SOME, rocm: true, backend: 'HIP (ROCm)' })).toBeUndefined()
    expect(note({ ...SOME, rocm: true, answering: false })).toBeUndefined()
    expect(aboutText({ name: 'Fornax4j Studio' }, aboutSections({ ...SOME, rocm: true }))).not.toContain('ROCm')
  })
  it('shows a path that still says whose home it is, and leaves it out of the copied text', () => {
    for (const path of ['/home/me/hub', '/var/home/me/out', '/Users/me/Library/Logs/x.log']) expect(revealsHome(path), path).toBe(true)
    for (const path of ['~/hub', '/tmp/log', '/opt/fornax/lib', '/data/hub', 'unknown']) expect(revealsHome(path), path).toBe(false)
    const elsewhere = { ...SOME, models: '/home/someone/hub', outputs: '/Users/me/out', libraries: '/opt/fornax/lib' }
    expect(row(elsewhere, 'Models')).toMatch(/^\/home\/someone\/hub/)
    const copied = aboutText({ name: 'Fornax4j Studio' }, aboutSections(elsewhere))
    expect(copied).not.toContain('someone')
    expect(copied).not.toContain('/Users/me')
    expect(copied).toContain('Native libraries: /opt/fornax/lib')
    expect(copied).toContain('Logs: /tmp/log')
    // Shortened by about.cjs, a path in this home is copied as it is.
    expect(aboutText({ name: 'Fornax4j Studio' }, aboutSections(SOME))).toContain('Models: ~/hub')
  })
  it('says what models run on: the GPUs, else the CPU, else what there is, and where', () => {
    const gpu = { type: 'gpu', label: 'RTX 6000 (CUDA, 96 GB)' }, igpu = { type: 'integrated_gpu', label: 'Radeon (Vulkan, 70 GB)' }
    const cpu = { type: 'cpu', label: 'Ryzen (CPU, 128 GB)' }, blas = { type: 'accelerator', label: 'BLAS' }
    expect(modelsRunOn([gpu, igpu, cpu, blas])).toBe('RTX 6000 (CUDA, 96 GB); Radeon (Vulkan, 70 GB)')
    expect(modelsRunOn([cpu, blas])).toBe('Ryzen (CPU, 128 GB)')
    expect(modelsRunOn([blas])).toBe('BLAS')
    expect(modelsRunOn([])).toBe('unknown')
    const models = (f: AboutFacts) => aboutSections(f).flatMap(s => s.facts).find(x => x.name === 'Models run on')
    expect(models(SOME)?.note).toBeUndefined()
    expect(models({ ...SOME, devicesOnServer: true })?.note).toBe(ON_SERVER_NOTE)
    expect(aboutText({ name: 'Fornax4j Studio' }, aboutSections({ ...SOME, devicesOnServer: true }))).not.toContain(ON_SERVER_NOTE)
  })
  it('has a short form for the title', () => {
    expect(shortAbout(null)).toBe('Fornax4j Studio')
    expect(shortAbout({ ...NONE, studio: '0.2.1' })).toBe('Fornax4j Studio 0.2.1')
    expect(shortAbout(SOME)).toBe('Fornax4j Studio 0.2.1 · Fornax4j 0.4.0')
    expect(shortAbout(SOME, 'HTTP 502')).toBe('Fornax4j Studio 0.2.1 · Fornax4j 0.4.0 · Fornax backend not answering')
  })
})

describe('the Display GPU row (fornax-studio#163)', () => {
  it('says it is what the window draws with, not where models run', () => {
    const row = aboutSections(NONE).flatMap(s => s.facts).find(f => f.name === 'Display GPU')
    expect(JSON.stringify(row)).toContain(DISPLAY_GPU_NOTE)
  })
})
