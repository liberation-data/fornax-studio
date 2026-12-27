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
const app = Object.assign(stub(), {
  getPath: () => path.join(root, 'userData'), getAppPath: () => path.join(root, 'app'), setPath: () => {},
  isPackaged: false, requestSingleInstanceLock: () => true, on: (e, f) => appEvents.on(e, f), whenReady: () => Promise.resolve(),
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
  const answers = []
  for (const [channel, ...args] of JSON.parse(steps)) answers.push(await handlers[channel](event, ...args))
  appEvents.emit('before-quit')
  fs.writeFileSync(path.join(root, 'result.json'), JSON.stringify({ answers, forks }))
  process.exit(0)
})
`

/** Answers where the backend would, noting what it was started with; exits at once on the engine FAIL_ON names. */
const JAVA = `#!${process.execPath}
const fs = require('fs'), http = require('http')
const { FORNAX_STUDIO_ENGINE: engine, FORNAX_LOCAL: local, FORNAX_STUDIO_SERVER_COMMAND: command } = process.env
fs.appendFileSync(process.env.STARTS, JSON.stringify({ engine, local, command }) + '\\n')
if (engine === process.env.FAIL_ON) process.exit(1)
http.createServer((q, r) => r.end()).listen(Number(process.env.FORNAX_STUDIO_PORT), '127.0.0.1')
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
      STARTS: path.join(root, 'starts'), ...env,
    },
    stdio: 'ignore',
  })
  // One that hangs is ended, and fails the test.
  const late = setTimeout(() => child.kill('SIGKILL'), 15_000)
  const code = await new Promise(resolve => child.on('exit', resolve))
  clearTimeout(late)
  expect(code).toBe(0)
  const starts = fs.existsSync(path.join(root, 'starts'))
    ? fs.readFileSync(path.join(root, 'starts'), 'utf8').trim().split('\n').map(line => JSON.parse(line)) : []
  return { root, starts, backend: `http://127.0.0.1:${backendPort}`, ...JSON.parse(fs.readFileSync(path.join(root, 'result.json'), 'utf8')) }
}

describe.skipIf(process.platform === 'win32')('the backend started again', () => {
  it('runs the shared server with Studio\'s own launcher, then holds off it, then joins it again', async () => {
    const { root, starts, answers, forks, backend } = await run([
      ['studio:server-choice-save', 'shared'], ['studio:shared-hold'], ['studio:shared-resume'],
    ])
    const launcher = path.join(root, 'userData/shared-server/fornax')
    expect(starts).toEqual([
      { engine: 'studio' }, { engine: 'shared', command: launcher }, { engine: 'studio', local: 'off' }, { engine: 'shared', command: launcher },
    ])
    expect(fs.readFileSync(launcher, 'utf8')).toContain(path.join(root, 'app/server/fornax-cli/lib'))
    expect(answers.map(a => a.failed)).toEqual([undefined, undefined, undefined])
    expect(forks).toEqual([backend])
  }, 20_000)

  it('starts Shared with no launcher when one can\'t be written', async () => {
    const { starts, answers } = await run([['studio:server-choice-save', 'shared']], {
      prepare: root => fs.writeFileSync(path.join(root, 'userData/shared-server'), ''),
    })
    expect(starts.at(-1)).toEqual({ engine: 'shared' })
    expect(answers[0].failed).toBeUndefined()
  }, 20_000)

  it('answers every change when java can\'t be run at all, rather than waiting on a process that never started', async () => {
    const { answers } = await run([['studio:server-choice-save', 'shared'], ['studio:server-choice-save', 'private']], {
      env: { FORNAX_STUDIO_JAVA: '/no/such/java' },
    })
    expect(answers.map(a => a.failed)).toEqual([expect.stringContaining('/no/such/java'), expect.stringContaining('/no/such/java')])
  }, 20_000)

  it('gives the studio\'s server the backend\'s address once it starts, after a first start that failed', async () => {
    const { answers, forks, backend } = await run([['studio:server-choice-save', 'shared']], { env: { FAIL_ON: 'studio' } })
    expect(answers[0].failed).toBeUndefined()
    expect(forks).toEqual(['http://127.0.0.1:1', backend])
  }, 20_000)
})
