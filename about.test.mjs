import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const require = createRequire(import.meta.url)
const { aboutFacts, shortened, folderBytes, rocmInstalled } = require('./about.cjs')

let dir
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'about-')) })
afterEach(() => fs.rmSync(dir, { recursive: true }))

const given = (health, extra = {}) => ({
  app: { version: '0.2.1', packaged: true }, versions: { electron: '45.5.0', chrome: '150.0', node: '24.1.0' }, system: 'Linux 7.3 x64',
  gpuInfo: async () => ({ auxAttributes: { glRenderer: 'AMD Radeon 8060S' }, gpuDevice: [{ active: true, driverVersion: '26.2.1' }] }),
  backend: 'http://127.0.0.1:1', secret: 's3cret', homes: ['/var/home/me', '/home/me'], logPath: '/tmp/log', outputs: '/var/home/me/.fornax-studio/outputs',
  fetchImpl: async () => ({ ok: true, json: async () => health }), ...extra,
})
const HEALTH = { ok: true, java: '25.0.3+9', fornaxLibraryPath: '/var/home/me/app/native', cacheRoot: '/var/home/me/.cache/huggingface/hub', stubs: ['chat'] }

describe('aboutFacts', () => {
  it('is what Electron and the backend say, with the home folder shortened', async () => {
    const f = await aboutFacts(given(HEALTH))
    expect(f).toMatchObject({
      studio: '0.2.1', packaged: true, electron: '45.5.0', chromium: '150.0', node: '24.1.0', system: 'Linux 7.3 x64',
      displayGpu: 'AMD Radeon 8060S', displayGpuDriver: '26.2.1', answering: true, java: '25.0.3+9', libraries: '~/app/native',
      stubs: ['chat'], models: '~/.cache/huggingface/hub', logs: '/tmp/log', outputs: '~/.fornax-studio/outputs',
    })
    expect(JSON.stringify(f)).not.toContain('/var/home/me')
  })

  it('says null, not a guess, for what the backend doesn\'t tell', async () => {
    expect(await aboutFacts(given(HEALTH))).toMatchObject({ fornax: null, fornaxCommit: null, engines: [], backend: null, devices: [], devicesOnServer: false, modelsBytes: null })
  })

  it('tells them once the backend does', async () => {
    const f = await aboutFacts(given({ ...HEALTH, fornaxVersion: '0.4.0', fornaxCommit: 'd955e5a', engines: [{ name: 'llama.cpp', version: 'b9000' }, { name: 'x' }, null, 7],
      gpuBackend: 'Vulkan', devices: [{ name: 'Vulkan0', backend: 'Vulkan', type: 'integrated_gpu', label: 'Radeon 8060S (Vulkan, radv Mesa 26.2, 70 GB)' },
        { label: 7 }, null, { type: 3, label: ' CPU ' }] }))
    expect(f).toMatchObject({ fornax: '0.4.0', fornaxCommit: 'd955e5a', engines: [{ name: 'llama.cpp', version: 'b9000' }, { name: 'x', version: null }], backend: 'Vulkan',
      devices: [{ type: 'integrated_gpu', label: 'Radeon 8060S (Vulkan, radv Mesa 26.2, 70 GB)' }, { type: null, label: 'CPU' }], devicesOnServer: false })
  })

  it('says what models run on there where they run on a server, as the backend asks it', async () => {
    const here = [{ type: 'gpu', label: 'This GPU (Vulkan)' }]
    const there = [{ type: 'gpu', label: 'NVIDIA RTX 6000 (CUDA, 96 GB)' }]
    const answers = { '/api/health': { ...HEALTH, devices: here }, '/api/placement': { placement: 'server', devices: there } }
    const fetchImpl = vi.fn(async url => ({ ok: true, json: async () => answers[new URL(url).pathname] }))
    expect(await aboutFacts(given(null, { fetchImpl }))).toMatchObject({ devices: there, devicesOnServer: true })
    answers['/api/placement'] = { placement: 'local', devices: [] }
    expect(await aboutFacts(given(null, { fetchImpl }))).toMatchObject({ devices: here, devicesOnServer: false })
    answers['/api/placement'] = { placement: 'server' }   // a backend from before devices
    expect(await aboutFacts(given(null, { fetchImpl }))).toMatchObject({ devices: [], devicesOnServer: true })
    expect(fetchImpl.mock.calls.every(([, init]) => init.headers['x-fornax-studio-secret'] === 's3cret')).toBe(true)
  })

  it.each([
    ['is down', async () => { throw new Error('refused') }],
    ['refuses', async () => ({ ok: false, json: async () => ({ java: 'x' }) })],
    ['answers nonsense', async () => ({ ok: true, json: async () => 'x' })],
  ])('still tells the app\'s own when the backend %s', async (_, fetchImpl) => {
    expect(await aboutFacts(given(null, { fetchImpl }))).toMatchObject({ studio: '0.2.1', answering: false, java: null, models: null, modelsBytes: null, logs: '/tmp/log' })
  })

  it('lets out the fields it names and nothing else: no secret, no token', async () => {
    const fetchImpl = vi.fn(async () => ({ ok: true, json: async () => ({ ...HEALTH, token: 'hf_abc', env: { HF_TOKEN: 'hf_abc' }, secret: 's3cret' }) }))
    const out = JSON.stringify(await aboutFacts(given(null, { fetchImpl })))
    expect(out).not.toMatch(/hf_abc|s3cret/)
    expect(fetchImpl.mock.calls[0][1].headers).toEqual({ 'x-fornax-studio-secret': 's3cret' })
  })

  it('knows no GPU from a software renderer, or none that answers', async () => {
    for (const gpuInfo of [async () => { throw new Error('off') }, async () => ({}), async () => ({ auxAttributes: { glRenderer: 'ANGLE (Google, SwiftShader)' }, gpuDevice: [{ driverVersion: '1' }] })]) {
      expect(await aboutFacts(given(HEALTH, { gpuInfo }))).toMatchObject({ displayGpu: null, displayGpuDriver: null })
    }
  })

  // What Electron 45 gives on Linux (Fedora, Wayland, Radeon 8060S): the PCI ids alone, though the GPU process draws with ANGLE.
  const LINUX = { auxAttributes: { glImplementationParts: '(gl=none,angle=none)', inProcessGpu: true }, gpuDevice: [{ active: true, deviceId: 5510, gpuPreference: 0, vendorId: 4098 }] }
  const display = async (gpuInfo, webglRenderer) => {
    const f = await aboutFacts(given(HEALTH, { gpuInfo: async () => gpuInfo, ...(webglRenderer ? { webglRenderer } : {}) }))
    return [f.displayGpu, f.displayGpuDriver]
  }

  it('names the display GPU from WebGL\'s renderer where Electron gives only its ids (Linux)', async () => {
    const webgl = async () => 'ANGLE (AMD, AMD Radeon 8060S Graphics (radeonsi strix_halo ACO), OpenGL ES 3.2)'
    expect(await display(LINUX, webgl)).toEqual(['AMD Radeon 8060S Graphics', null])
    expect(await display(LINUX, async () => 'ANGLE (AMD, AMD Radeon 8060S Graphics (radeonsi strix_halo ACO), OpenGL ES 3.2 Mesa 26.2.8)'))
      .toEqual(['AMD Radeon 8060S Graphics', 'Mesa 26.2.8'])
    expect(await display(LINUX, async () => 'ANGLE (Mesa, llvmpipe (LLVM 21.1.8 256 bits), OpenGL ES 3.2)')).toEqual([null, null])
  })

  it('names it by vendor and device id when nothing else does', async () => {
    expect(await display(LINUX)).toEqual(['AMD, device 0x1586', null])
    expect(await display(LINUX, async () => { throw new Error('page gone') })).toEqual(['AMD, device 0x1586', null])
    expect(await display(LINUX, async () => null)).toEqual(['AMD, device 0x1586', null])
    expect(await display({ gpuDevice: [{ active: true, vendorId: 0x10de, deviceId: 0x2684 }] })).toEqual(['NVIDIA, device 0x2684', null])
    expect(await display({ gpuDevice: [{ active: true, vendorId: 0x1234, deviceId: 1 }] })).toEqual([null, null])
  })

  it('reads ANGLE\'s renderer as macOS and Windows give it, with the device\'s driver', async () => {
    expect(await display({ auxAttributes: { glRenderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M4 Max, Unspecified Version)' },
      gpuDevice: [{ active: true, vendorId: 0x106b, deviceId: 0 }] })).toEqual(['Apple M4 Max', null])
    expect(await display({ auxAttributes: { glRenderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4090 (0x00002684) Direct3D11 vs_5_0 ps_5_0, D3D11)' },
      gpuDevice: [{ active: false, vendorId: 0x8086, driverVersion: '31.0.101' }, { active: true, vendorId: 0x10de, deviceId: 0x2684, driverVersion: '32.0.15.6094' }] }))
      .toEqual(['NVIDIA GeForce RTX 4090', '32.0.15.6094'])
  })

  it('waits for a page that does not answer only so long', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    try {
      const facts = display(LINUX, () => new Promise(() => {}))
      await vi.advanceTimersByTimeAsync(2000)
      expect(await facts).toEqual(['AMD, device 0x1586', null])
    } finally {
      vi.useRealTimers()
    }
  })

  it('does not measure the model folder again when it is read again soon after', async () => {
    const walk = vi.spyOn(fs.promises, 'readdir')
    const read = () => aboutFacts(given({ ...HEALTH, cacheRoot: dir }))
    try {
      await Promise.all([read(), read()])
      await read()
      expect(walk).toHaveBeenCalledTimes(1)
      vi.useFakeTimers({ now: Date.now() + 61000, toFake: ['Date'] })
      await read()
      expect(walk).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
      walk.mockRestore()
    }
  })

  it('measures a folder that could not be read again at once, and another folder for itself', async () => {
    const at = async name => (await aboutFacts(given({ ...HEALTH, cacheRoot: path.join(dir, name) }))).modelsBytes
    const put = (name, size) => {
      fs.mkdirSync(path.join(dir, name))
      fs.writeFileSync(path.join(dir, name, 'f'), 'x'.repeat(size))
    }
    expect(await at('new')).toBeNull()
    put('new', 10)
    put('other', 20)
    expect(await at('new')).toBe(10)
    expect(await at('other')).toBe(20)
    expect(await at('new')).toBe(10)
  })

  it('does not walk again a folder that took too long', async () => {
    const readdir = fs.promises.readdir
    let now = 1e12
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => now)
    const walk = vi.spyOn(fs.promises, 'readdir').mockImplementation(async (...args) => {
      now += 6000
      return readdir(...args)
    })
    try {
      fs.writeFileSync(path.join(dir, 'f'), 'x')
      for (let i = 0; i < 2; i++) expect((await aboutFacts(given({ ...HEALTH, cacheRoot: dir }))).modelsBytes).toBeNull()
      expect(walk).toHaveBeenCalledTimes(1)
    } finally {
      walk.mockRestore()
      clock.mockRestore()
    }
  })

  it('measures the model folder', async () => {
    fs.writeFileSync(path.join(dir, 'a'), 'x'.repeat(1000))
    expect((await aboutFacts(given({ ...HEALTH, cacheRoot: dir }))).modelsBytes).toBe(1000)
  })
})

describe('shortened', () => {
  it('shortens the home folder, only it, and wherever it is', () => {
    expect(shortened('/home/me', '/home/me')).toBe('~')
    expect(shortened('at /home/me/x and /home/me/y', '/home/me')).toBe('at ~/x and ~/y')
    expect(shortened('/home/melanie/x', '/home/me')).toBe('/home/melanie/x')
    expect(shortened('C:\\Users\\me\\x', 'C:\\Users\\me')).toBe('~\\x')
    expect(shortened('/etc/x', '/')).toBe('/etc/x')
    expect(shortened('/a/x /b/y', ['/a', '/b', undefined])).toBe('~/x ~/y')
    expect(shortened('two\nlines', '/home/me')).toBe('two lines')
    // Fedora's /home is a link to /var/home: whichever the folders are in, neither is left in half.
    expect(shortened('/var/home/me/x /home/me/y', ['/home/me', '/var/home/me'])).toBe('~/x ~/y')
    // Cut to length after it is shortened, or the cut could leave half of the name.
    expect(shortened(`${'x'.repeat(490)} /home/melanie/models`, '/home/melanie')).not.toContain('mel')
    for (const nothing of ['', '  ', null, undefined, 7]) expect(shortened(nothing, '/h')).toBeNull()
  })
})

describe('folderBytes', () => {
  it('counts a file once, however it is linked, and follows no link out', async () => {
    fs.mkdirSync(path.join(dir, 'blobs'))
    fs.mkdirSync(path.join(dir, 'snap'))
    fs.writeFileSync(path.join(dir, 'blobs', 'a'), 'x'.repeat(300))
    fs.symlinkSync('../blobs/a', path.join(dir, 'snap', 'a'))
    fs.linkSync(path.join(dir, 'blobs', 'a'), path.join(dir, 'snap', 'hard'))
    fs.symlinkSync('/', path.join(dir, 'root'))
    expect(await folderBytes(dir)).toBe(300)
  })
  it('gives up, rather than tell part of it', async () => {
    fs.writeFileSync(path.join(dir, 'a'), 'x')
    fs.writeFileSync(path.join(dir, 'b'), 'x')
    expect(await folderBytes(dir, { maxEntries: 1 })).toBeNull()
    expect(await folderBytes(dir, { timeoutMs: -1 })).toBeNull()
    expect(await folderBytes(path.join(dir, 'none'))).toBeNull()
  })
})

describe('rocmInstalled', () => {
  const at = (where, name) => dir => {
    if (dir === where) return ['libc.so.6', name]
    throw new Error('ENOENT')
  }
  it('finds the runtime where Fedora, Debian and AMD put it', () => {
    for (const dir of ['/usr/lib64', '/usr/lib/x86_64-linux-gnu', '/opt/rocm/lib']) expect(rocmInstalled('linux', at(dir, 'libamdhip64.so.7')), dir).toBe(true)
  })
  it('says no without it, when no folder can be read, and off Linux', () => {
    expect(rocmInstalled('linux', at('/usr/lib64', 'libvulkan.so.1'))).toBe(false)
    expect(rocmInstalled('linux', at('/nowhere', 'libamdhip64.so.7'))).toBe(false)
    expect(rocmInstalled('darwin', at('/usr/lib64', 'libamdhip64.so.7'))).toBe(false)
  })
})
