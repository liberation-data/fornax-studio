// The keys file and the Hugging Face token against the real backend, so the app's side and the server's (fornax4j's
// KeysFile, and its hub token route) can't drift apart. Needs a fornax-studio-server jar with FORNAX_STUDIO_ENGINE
// (fornax4j#786; the token cases need #798) and its native
// libraries: FORNAX_STUDIO_E2E_JAR=<jar> FORNAX_LIBRARY_PATH=<native> npx vitest run server-keys.e2e.test.mjs
// Skipped without them, as in CI.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { afterEach, describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const { ensureAppKey } = require('./server-keys.cjs')
const { tokenStore, sendToken } = require('./hub-token.cjs')
const { backendCommand, waitForServer } = require('./server-start.cjs')

const JAR = process.env.FORNAX_STUDIO_E2E_JAR
const run = JAR && process.env.FORNAX_LIBRARY_PATH && process.platform !== 'win32'
const plainStorage = { isEncryptionAvailable: () => true, getSelectedStorageBackend: () => 'test', encryptString: s => Buffer.from(s), decryptString: b => b.toString() }

const freePort = () => new Promise(resolve => {
  const probe = net.createServer().listen(0, '127.0.0.1', () => { const { port } = probe.address(); probe.close(() => resolve(port)) })
})

const started = []
const roots = []
// Each backend is stopped, and gone, before its folders are removed.
afterEach(async () => {
  await Promise.all(started.splice(0).map(child => child.exitCode != null || child.signalCode != null ? null
    : new Promise(resolve => { child.once('exit', resolve); child.kill('SIGTERM') })))
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true })
})

/**
 * Starts the backend in server mode on `home`, with the launch's `secret` if given: resolves to its placement, with the
 * backend's own URL as `base`, or rejects with its last line when it exits.
 */
async function backend(home, secret) {
  const port = await freePort()
  const env = { PATH: process.env.PATH, HOME: os.homedir(), JAVA_HOME: process.env.JAVA_HOME, FORNAX_STUDIO_JAR: JAR,
    FORNAX_LIBRARY_PATH: process.env.FORNAX_LIBRARY_PATH, FORNAX_STUDIO_HOME: home, HF_HUB_CACHE: path.join(home, '..', 'hf'),
    FORNAX_STUDIO_ENGINE: 'server' }
  const { command, args, env: childEnv } = backendCommand({ env, roots: [], port, parentPid: process.pid, secret })
  const child = spawn(command, args, { env: childEnv, stdio: ['ignore', 'pipe', 'pipe'] })
  started.push(child)
  let out = ''
  for (const s of [child.stdout, child.stderr]) s.on('data', d => { out += d })
  let exited = null
  child.on('exit', code => { exited = `exit ${code}: ${out.trim().split('\n').at(-1)}` })
  await waitForServer(`http://127.0.0.1:${port}/api/health`, { timeoutMs: 60_000, stopped: () => exited })
  const base = `http://127.0.0.1:${port}`
  const headers = secret ? { 'x-fornax-studio-secret': secret } : {}
  return { ...await (await fetch(`${base}/api/placement`, { headers })).json(), base }
}

const setup = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'server-keys-e2e-'))
  roots.push(root)
  fs.mkdirSync(path.join(root, 'hf'))
  return { home: path.join(root, 'home'), store: tokenStore({ dir: path.join(root, 'userData'), safeStorage: plainStorage, name: 'k.bin' }) }
}

describe.skipIf(!run)('the keys file, with the real backend', () => {
  it('lets another app in with the key the app wrote, and no other', async () => {
    const { home, store } = setup()
    expect(ensureAppKey({ home, store }).written).toBe(true)
    const placement = await backend(home)
    expect(placement.inProcess).toBe(true)
    const models = key => fetch(`${placement.server}/v1/models`, { headers: { authorization: `Bearer ${key}` } }).then(r => r.status)
    expect(await models(store.read())).toBe(200)
    expect(await models('fxk_not-this-one')).toBe(401)
  }, 90_000)

  it('writes no file where the server would refuse one, and the backend starts without it', async () => {
    const { home, store } = setup()
    fs.mkdirSync(path.join(home, 'server'), { recursive: true, mode: 0o700 })
    fs.chmodSync(path.join(home, 'server'), 0o770)
    expect(ensureAppKey({ home, store }).written).toBe(false)
    expect((await backend(home)).inProcess).toBe(true)
  }, 90_000)

  it('says the backend won\'t start when such a file is already there, as the server then refuses', async () => {
    const { home, store } = setup()
    ensureAppKey({ home, store })
    fs.chmodSync(path.join(home, 'server'), 0o770)
    expect(ensureAppKey({ home, store }).says).toContain('The backend won\'t start')
    await expect(backend(home)).rejects.toThrow(/exit 1: .*keys file/)
  }, 90_000)
})

// fornax4j#798: in server mode the backend takes the app's Hugging Face token from Settings, as it does with no server.
describe.skipIf(!run)('the Hugging Face token, with the real backend in server mode', () => {
  const secret = 'e2e-launch-secret'
  const token = 'hf_e2eNotARealToken0000000000000000'
  it('takes the token from the app with the launch\'s secret, and clears it', async () => {
    const { home } = setup()
    const { base, inProcess, features } = await backend(home, secret)
    expect(inProcess).toBe(true)
    expect(features.hubToken).toBe('local')
    expect(await sendToken(base, token, secret)).toBe(true)
    expect(await sendToken(base, null, secret)).toBe(false)
  }, 90_000)

  it('refuses the token without the launch\'s secret', async () => {
    const { home } = setup()
    const { base } = await backend(home, secret)
    await expect(sendToken(base, token, null)).rejects.toThrow(/refused the token \(HTTP 403\)/)
    const hub = await (await fetch(`${base}/api/hub`, { headers: { 'x-fornax-studio-secret': secret } })).json()
    expect(hub.tokenSet).toBe(false)
  }, 90_000)
})
