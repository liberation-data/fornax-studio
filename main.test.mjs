// main.cjs's restart of the backend, driven in a process of its own: a stand-in for Electron, a stand-in java that
// listens where the backend would, and a temp folder for everything the app writes.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const APP = path.dirname(fileURLToPath(import.meta.url))

const HARNESS = `
const Module = require('module'), fs = require('fs'), path = require('path'), http = require('http'), { EventEmitter } = require('events')
const [, , appDir, root, steps] = process.argv
const stub = () => new Proxy(function () {}, {
  get: (t, k) => (k === 'then' ? undefined : k === Symbol.toPrimitive ? () => '' : k in t && k !== 'name' && k !== 'length' ? t[k] : (t[k] = stub())),
  apply: () => stub(), construct: () => stub(),
})
const handlers = {}, forks = [], appEvents = new EventEmitter()
let opened
const window = new Promise(resolve => { opened = resolve })
// The account's home as the OS records it (install-record.cjs), always in the temp folder: never the real one.
require('os').userInfo = () => ({ username: 'alex', uid: process.getuid(), gid: process.getgid(), shell: '/bin/sh', homedir: path.join(root, 'account') })
const app = Object.assign(stub(), {
  getPath: () => path.join(root, 'userData'), getAppPath: () => path.join(root, 'app'), setPath: () => {},
  isPackaged: process.env.PACKAGED === '1', requestSingleInstanceLock: () => true, on: (e, f) => appEvents.on(e, f), whenReady: () => Promise.resolve(),
  quit: () => process.exit(3),
})
const BrowserWindow = function () { opened(); return stub() }
BrowserWindow.getAllWindows = () => []
const utilityProcess = { fork: (file, args, { env }) => {
  const child = Object.assign(new EventEmitter(), { pid: 1, stdout: new EventEmitter(), stderr: new EventEmitter() })
  const server = http.createServer((q, r) => r.end()).listen(Number(env.PORT), 'localhost')
  child.kill = () => { child.pid = undefined; server.closeAllConnections(); server.close(() => child.emit('exit', 0)) }
  forks.push(env.FORNAX_STUDIO_SERVER)
  return child
} }
const electron = { app, BrowserWindow, utilityProcess, ipcMain: { handle: (c, f) => { handlers[c] = f }, on: () => {} },
  Menu: stub(), clipboard: stub(), dialog: stub(), nativeTheme: stub(), shell: stub(), screen: stub(),
  safeStorage: { isEncryptionAvailable: () => false } }
const load = Module._load
Module._load = function (request, ...rest) { return request === 'electron' ? electron : load.call(this, request, ...rest) }
require(path.join(appDir, 'main.cjs'))
window.then(async () => {
  const event = { senderFrame: { url: 'http://localhost:' + process.env.PORT + '/' } }
  // Each step is asked as the page would, and answered before the next; '&' first, it isn't waited for; 'quit' quits,
  // 'wait' waits as long as it says, and 'placement' reads the backend's placement, as each window does on every change.
  const answers = []
  let quit = false
  for (const [channel, ...args] of JSON.parse(steps)) {
    if (channel === 'quit') { quit = true; appEvents.emit('before-quit'); continue }
    if (channel === 'wait') { await new Promise(resolve => setTimeout(resolve, args[0])); continue }
    if (channel === 'placement') { answers.push(await fetch('http://127.0.0.1:' + process.env.FORNAX_STUDIO_PORT + '/api/placement').then(r => r.json())); continue }
    const answer = handlers[channel.replace(/^&/, '')](event, ...args)
    answers.push(channel.startsWith('&') ? answer : await answer)
  }
  for (let i = 0; i < answers.length; i++) answers[i] = await answers[i]
  if (quit) await new Promise(resolve => setTimeout(resolve, 1000))
  else appEvents.emit('before-quit')
  fs.writeFileSync(path.join(root, 'result.json'), JSON.stringify({ answers, forks }))
  process.exit(0)
})
`

/**
 * Answers where the backend would, noting what it was started with, and the shared server's routes, noting each asked and
 * whether it carried the launch's secret; exits at once on the engine FAIL_ON names. It holds itself off the shared server
 * as the backend does: a stop holds it, a start ends that, and its placement says "stopped": true while held, else nothing.
 */
const JAVA = `#!${process.execPath}
const fs = require('fs'), http = require('http')
const { FORNAX_STUDIO_ENGINE: engine, FORNAX_LOCAL: local, FORNAX_STUDIO_SERVER_COMMAND: command, FORNAX_STUDIO_SECRET: secret } = process.env
fs.appendFileSync(process.env.STARTS, JSON.stringify({ engine, local, command }) + '\\n')
if (engine === process.env.FAIL_ON) process.exit(1)
// Slow to stop, as a backend unloading its models is.
if (process.env.SLOW_STOP) process.on('SIGTERM', () => setTimeout(() => process.exit(0), Number(process.env.SLOW_STOP)))
const ROUTES = {
  '/api/server/stop': { outcome: 'stopped', pid: 4242, reason: 'stopped it' },
  '/api/server/start': { outcome: 'started', reason: 'started it' },
}
let held = false
http.createServer((q, r) => {
  if (q.method === 'GET' && q.url === '/api/placement') return r.end(JSON.stringify({ placement: 'server', shared: true, ...(held ? { stopped: true } : {}) }))
  const answer = q.method === 'POST' && ROUTES[q.url]
  if (answer) fs.appendFileSync(process.env.ASKED, JSON.stringify({ route: q.url, secret: !!secret && q.headers['x-fornax-studio-secret'] === secret }) + '\\n')
  if (answer && process.env.NO_ROUTES) { r.writeHead(404); return r.end() }
  if (answer) held = q.url === '/api/server/stop'
  // With STOP_FAILS, the stop errs after holding the backend off, which the placement then says.
  if (process.env.STOP_FAILS && q.url === '/api/server/stop') { r.writeHead(500); return r.end('{}') }
  r.end(answer ? JSON.stringify(answer) : undefined)
}).listen(Number(process.env.FORNAX_STUDIO_PORT), '127.0.0.1')
`

const freePort = () => new Promise(resolve => {
  const server = net.createServer().listen(0, '127.0.0.1', () => {
    const { port } = server.address()
    server.close(() => resolve(port))
  })
})

/** The app, started and then asked `steps` as the page would; what it answered, and what it started. */
async function run(steps, { env = {}, prepare = () => {} } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-main-'))
  const put = (file, text, mode) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    fs.writeFileSync(path.join(root, file), text, { mode })
  }
  put('harness.cjs', HARNESS)
  put('java', JAVA, 0o755)
  put('app/server.jar', '')
  put('app/.next/standalone/server.js', '')
  put('app/server/fornax-cli/bin/fornax', "#!/bin/sh\nJ='@FORNAX_JAVA@' L='@FORNAX_CLI_LIB@' N='@FORNAX_LIBRARY_PATH@'\n")
  fs.mkdirSync(path.join(root, 'app/server/fornax-cli/lib'))
  fs.mkdirSync(path.join(root, 'userData'))
  prepare(root)
  const [port, backendPort] = [await freePort(), await freePort()]
  const child = spawn(process.execPath, [path.join(root, 'harness.cjs'), APP, root, JSON.stringify(steps)], {
    env: {
      PATH: process.env.PATH, HOME: root, TMPDIR: root, PORT: String(port), FORNAX_STUDIO_PORT: String(backendPort),
      FORNAX_STUDIO_JAR: path.join(root, 'app/server.jar'), FORNAX_STUDIO_JAVA: path.join(root, 'java'),
      STARTS: path.join(root, 'starts'), ASKED: path.join(root, 'asked'), ...env,
    },
    stdio: 'ignore',
  })
  // One that hangs is ended, and fails the test.
  const late = setTimeout(() => child.kill('SIGKILL'), 15_000)
  const code = await new Promise(resolve => child.on('exit', resolve))
  clearTimeout(late)
  expect(code).toBe(0)
  const lines = file => (fs.existsSync(path.join(root, file))
    ? fs.readFileSync(path.join(root, file), 'utf8').trim().split('\n').map(line => JSON.parse(line)) : [])
  return { root, starts: lines('starts'), asked: lines('asked'), backend: `http://127.0.0.1:${backendPort}`, ...JSON.parse(fs.readFileSync(path.join(root, 'result.json'), 'utf8')) }
}

describe.skipIf(process.platform === 'win32')('the backend started again', () => {
  it('runs the shared server with Studio\'s own launcher; Stop and Start ask the backend, with the secret, and start nothing again', async () => {
    const { root, starts, asked, answers, forks, backend } = await run([
      ['studio:server-choice-save', 'shared'], ['placement'], ['studio:shared-stop'], ['placement'], ['studio:shared-start'], ['placement'],
    ])
    const launcher = path.join(root, 'userData/shared-server/fornax')
    expect(starts).toEqual([{ engine: 'studio' }, { engine: 'shared', command: launcher }])
    expect(fs.readFileSync(launcher, 'utf8')).toContain(path.join(root, 'app/server/fornax-cli/lib'))
    expect(asked).toEqual([{ route: '/api/server/stop', secret: true }, { route: '/api/server/start', secret: true }])
    // The app keeps no stopped of its own: the backend's placement says it, as each window reads it.
    expect(answers.map(a => ('message' in a ? [a.busy, a.message] : a.stopped))).toEqual([
      [false, 'Now using the shared server'], undefined,
      [false, 'Stopped the shared server (pid 4242).'], true,
      [false, 'Started the shared server.'], undefined,
    ])
    expect(answers.filter(a => 'message' in a).every(a => !('stopped' in a))).toBe(true)
    expect(forks).toEqual([backend])
  }, 20_000)

  it('says a backend without the stop route is too old to stop the shared server', async () => {
    const { answers, asked } = await run([['studio:server-choice-save', 'shared'], ['studio:shared-stop'], ['placement']], { env: { NO_ROUTES: '1' } })
    expect(asked).toEqual([{ route: '/api/server/stop', secret: true }])
    expect(answers[1]).toMatchObject({ busy: false, message: 'Couldn’t stop the shared server: this Studio’s backend is too old to stop it. A newer Fornax4j Studio can.' })
    expect(answers[2].stopped).toBeUndefined()
  }, 20_000)

  it('says it couldn\'t tell how a stop ended when it failed; the backend\'s placement then says it is stopped', async () => {
    const { answers, asked, starts } = await run([['studio:server-choice-save', 'shared'], ['studio:shared-stop'], ['placement']], { env: { STOP_FAILS: '1' } })
    expect(asked).toEqual([{ route: '/api/server/stop', secret: true }])
    expect(answers[1]).toMatchObject({ busy: false, message: 'Studio couldn’t tell whether the shared server stopped: the backend answered HTTP 500.' })
    expect(answers[2].stopped).toBe(true)
    expect(starts).toEqual([{ engine: 'studio' }, expect.objectContaining({ engine: 'shared' })])
  }, 20_000)

  it('starts no backend after quit, when a switch was waiting for the old one to stop', async () => {
    const { starts, answers } = await run([['&studio:server-choice-save', 'shared'], ['wait', 200], ['quit']], { env: { SLOW_STOP: '600' } })
    expect(starts).toEqual([{ engine: 'studio' }])
    expect(answers[0].message).toContain('Studio is quitting.')
  }, 20_000)

  it('starts Shared with no launcher when one can\'t be written', async () => {
    const { starts, answers } = await run([['studio:server-choice-save', 'shared']], {
      prepare: root => fs.writeFileSync(path.join(root, 'userData/shared-server'), ''),
    })
    expect(starts.at(-1)).toEqual({ engine: 'shared' })
    expect(answers[0].message).toBe('Now using the shared server')
  }, 20_000)

  it('answers every change when java can\'t be run at all, rather than waiting on a process that never started', async () => {
    const { answers } = await run([['studio:server-choice-save', 'shared'], ['studio:server-choice-save', 'private']], {
      env: { FORNAX_STUDIO_JAVA: '/no/such/java' },
    })
    expect(answers.map(a => a.message)).toEqual([expect.stringContaining('/no/such/java'), expect.stringContaining('/no/such/java')])
    expect(answers.map(a => a.busy)).toEqual([false, false])
  }, 20_000)

  it('gives the studio\'s server the backend\'s address once it starts, after a first start that failed', async () => {
    const { answers, forks, backend } = await run([['studio:server-choice-save', 'shared']], { env: { FAIL_ON: 'studio' } })
    expect(answers[0].message).toBe('Now using the shared server')
    expect(forks).toEqual(['http://127.0.0.1:1', backend])
  }, 20_000)

  it('renders Studio\'s own launcher at every launch, though Private gets none', async () => {
    const { root, starts } = await run([])
    expect(starts).toEqual([{ engine: 'studio' }])
    expect(fs.readFileSync(path.join(root, 'userData/shared-server/fornax'), 'utf8')).toContain(path.join(root, 'app/server/fornax-cli/lib'))
  }, 20_000)

  it('writes the account\'s install record when packaged (fornax4j#1457), and none from a checkout', async () => {
    const record = root => path.join(root, 'account/.local/share/fornax/install.json')
    const packaged = await run([], { env: { PACKAGED: '1' }, prepare: root => fs.writeFileSync(path.join(root, 'app/server/fornax-cli/lib/fornax-cli-0.4.14.jar'), '') })
    expect(JSON.parse(fs.readFileSync(record(packaged.root), 'utf8'))).toMatchObject({ format: 1, launcher: path.join(packaged.root, 'userData/shared-server/fornax'),
      version: '0.4.14', installedBy: 'fornax-studio', app: packaged.root })
    const unpackaged = await run([])
    expect(fs.existsSync(record(unpackaged.root))).toBe(false)
  }, 20_000)

  it('neither writes the record nor renders the launcher from somewhere that goes away when Studio quits (an AppImage)', async () => {
    const record = root => path.join(root, 'account/.local/share/fornax/install.json')
    const appImage = await run([], { env: { PACKAGED: '1', APPIMAGE: '/home/alex/Fornax_Studio.AppImage' } })
    expect(fs.existsSync(record(appImage.root))).toBe(false)
    // a launcher rendered there would point into the mount, under the record an earlier launch wrote naming it
    expect(fs.existsSync(path.join(appImage.root, 'userData/shared-server/fornax'))).toBe(false)
  }, 20_000)
})
