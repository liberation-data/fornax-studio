import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const { serverChoice, savedChoice, engineFor, backendEnv, FILE, OLD_FILE } = require('./server-choice.cjs')

const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'server-choice-'))
/** An ipcMain that keeps its handlers, so a test can call them as the page would. */
const fakeIpc = () => {
  const handlers = {}
  return { handlers, handle: (channel, fn) => { handlers[channel] = fn } }
}
const STUDIO = { studio: true }
const fromStudio = event => event === STUDIO
/** A restart that records the environment the backend would start with each time, and can be made to fail. */
const fakeRestart = (choice, { fail = null } = {}) => {
  const starts = []
  const restart = async () => {
    starts.push(choice.sharing.backendEnv({}, { serverCommand: '/app/fornax' }))
    if (fail) throw new Error(fail)
  }
  return { starts, restart }
}
/** The choice, on a folder where `saved` is saved (null: nothing saved, so the default, Private). */
const setUp = ({ d = dir(), env = {}, fail = null, saved = 'shared' } = {}) => {
  if (saved) fs.writeFileSync(path.join(d, FILE), JSON.stringify({ choice: saved }))
  const ipcMain = fakeIpc()
  const box = {}
  const r = fakeRestart(box, { fail })
  box.sharing = serverChoice({ dir: d, env, ipcMain, fromStudio, restart: r.restart })
  return { d, ipcMain, sharing: box.sharing, starts: r.starts, call: (channel, ...args) => ipcMain.handlers[channel](STUDIO, ...args) }
}

describe('savedChoice', () => {
  it('is Private, the default (Shared is opt-in, fornax4j#1205 decision e), with nothing saved, or a file that can\'t be read', () => {
    const d = dir()
    expect(savedChoice(d)).toBe('private')
    fs.writeFileSync(path.join(d, FILE), '{not json')
    expect(savedChoice(d)).toBe('private')
    fs.writeFileSync(path.join(d, FILE), JSON.stringify({ choice: 'elsewhere' }))
    expect(savedChoice(d)).toBe('private')
  })

  it('keeps the choice Other apps\' switch made, until one is saved: on is Shared, off is Private', () => {
    const d = dir()
    fs.writeFileSync(path.join(d, OLD_FILE), JSON.stringify({ on: false }))
    expect(savedChoice(d)).toBe('private')
    fs.writeFileSync(path.join(d, OLD_FILE), JSON.stringify({ on: true }))
    expect(savedChoice(d)).toBe('shared')
    fs.writeFileSync(path.join(d, OLD_FILE), JSON.stringify({ on: 'yes' }))
    expect(savedChoice(d)).toBe('private')
    fs.writeFileSync(path.join(d, OLD_FILE), JSON.stringify({ on: false }))
    fs.writeFileSync(path.join(d, FILE), JSON.stringify({ choice: 'shared' }))
    expect(savedChoice(d)).toBe('shared')
  })
})

describe('engineFor', () => {
  it('takes the choice when nothing in the environment chooses', () => {
    expect(engineFor({ env: {}, choice: 'shared' })).toEqual({ engine: 'shared', by: 'settings' })
    expect(engineFor({ env: { FORNAX_STUDIO_ENGINE: ' ' }, choice: 'private' })).toEqual({ engine: 'studio', by: 'settings' })
  })

  it('lets FORNAX_STUDIO_ENGINE win over the choice, in any case, and FORNAX_SERVER leave it nothing to choose', () => {
    expect(engineFor({ env: { FORNAX_STUDIO_ENGINE: 'Server' }, choice: 'shared' })).toEqual({ engine: 'server', by: 'environment' })
    expect(engineFor({ env: { FORNAX_STUDIO_ENGINE: 'shared' }, choice: 'private' })).toEqual({ engine: 'shared', by: 'environment' })
    expect(engineFor({ env: { FORNAX_STUDIO_ENGINE: 'studio' }, choice: 'shared' })).toEqual({ engine: 'studio', by: 'environment' })
    expect(engineFor({ env: { FORNAX_SERVER: 'http://box:54154' }, choice: 'shared' })).toEqual({ engine: 'studio', by: 'fornax-server' })
  })
})

describe('backendEnv', () => {
  const shared = { engine: 'shared', by: 'settings' }
  it('starts Shared with Studio\'s own launcher when there is one, and Private on Studio\'s own engine', () => {
    expect(backendEnv({ A: '1' }, shared, { serverCommand: '/app/fornax' }))
      .toEqual({ A: '1', FORNAX_STUDIO_ENGINE: 'shared', FORNAX_STUDIO_SERVER_COMMAND: '/app/fornax' })
    expect(backendEnv({ A: '1' }, shared)).toEqual({ A: '1', FORNAX_STUDIO_ENGINE: 'shared' })
    expect(backendEnv({ A: '1' }, { engine: 'studio', by: 'settings' }, { serverCommand: '/app/fornax' })).toEqual({ A: '1', FORNAX_STUDIO_ENGINE: 'studio' })
  })

  it('held off the shared server, joins nothing and runs nothing here, so nothing starts it again', () => {
    expect(backendEnv({ A: '1', FORNAX_LOCAL: 'on' }, shared, { held: true, serverCommand: '/app/fornax' }))
      .toEqual({ A: '1', FORNAX_STUDIO_ENGINE: 'studio', FORNAX_LOCAL: 'off' })
  })

  it('leaves the environment as it is when it chose', () => {
    const env = { FORNAX_STUDIO_ENGINE: 'Server' }
    expect(backendEnv(env, { engine: 'server', by: 'environment' }, { held: true })).toBe(env)
  })
})

describe('serverChoice', () => {
  it('starts on Studio\'s own with nothing saved, and on Shared once Other apps\' switch was on', () => {
    expect(setUp({ saved: null }).call('studio:server-choice')).toEqual({ choice: 'private', engine: 'studio', by: 'settings', held: false })
    const d = dir()
    fs.writeFileSync(path.join(d, OLD_FILE), JSON.stringify({ on: true }))
    expect(setUp({ d, saved: null }).call('studio:server-choice')).toEqual({ choice: 'shared', engine: 'shared', by: 'settings', held: false })
  })

  it('switches at once: saves the choice and starts the backend again with the other engine', async () => {
    const { d, call, sharing, starts } = setUp()
    expect(call('studio:server-choice')).toEqual({ choice: 'shared', engine: 'shared', by: 'settings', held: false })
    expect(await call('studio:server-choice-save', 'private')).toEqual({ choice: 'private', engine: 'studio', by: 'settings', held: false })
    expect(starts).toEqual([{ FORNAX_STUDIO_ENGINE: 'studio' }])
    expect(JSON.parse(fs.readFileSync(path.join(d, FILE), 'utf8'))).toEqual({ choice: 'private' })
    expect(sharing.current()).toEqual({ engine: 'studio', by: 'settings' })
    expect(await call('studio:server-choice-save', 'shared')).toEqual({ choice: 'shared', engine: 'shared', by: 'settings', held: false })
    expect(starts[1]).toEqual({ FORNAX_STUDIO_ENGINE: 'shared', FORNAX_STUDIO_SERVER_COMMAND: '/app/fornax' })
  })

  it('starts nothing again for the choice already running', async () => {
    const { call, starts } = setUp()
    expect(await call('studio:server-choice-save', 'shared')).toEqual({ choice: 'shared', engine: 'shared', by: 'settings', held: false })
    expect(starts).toEqual([])
  })

  it('holds Studio off the shared server it stopped until Start server, or Shared chosen again', async () => {
    const { call, sharing, starts } = setUp()
    expect(await call('studio:shared-hold')).toEqual({ choice: 'shared', engine: 'shared', by: 'settings', held: true })
    expect(starts).toEqual([{ FORNAX_STUDIO_ENGINE: 'studio', FORNAX_LOCAL: 'off' }])
    // a later start, for any reason, stays held
    expect(sharing.backendEnv({}, { serverCommand: '/app/fornax' })).toEqual({ FORNAX_STUDIO_ENGINE: 'studio', FORNAX_LOCAL: 'off' })
    // held twice is still once
    expect((await call('studio:shared-hold')).held).toBe(true)
    expect(starts).toHaveLength(1)
    expect(await call('studio:shared-resume')).toEqual({ choice: 'shared', engine: 'shared', by: 'settings', held: false })
    expect(starts[1]).toEqual({ FORNAX_STUDIO_ENGINE: 'shared', FORNAX_STUDIO_SERVER_COMMAND: '/app/fornax' })
    // Private then Shared ends a hold too, as soon as Private is chosen
    await call('studio:shared-hold')
    expect(await call('studio:server-choice-save', 'private')).toEqual({ choice: 'private', engine: 'studio', by: 'settings', held: false })
    // so a late Start server starts nothing again
    const n = starts.length
    expect((await call('studio:shared-resume')).held).toBe(false)
    expect(starts).toHaveLength(n)
    expect((await call('studio:server-choice-save', 'shared')).held).toBe(false)
    expect(starts.at(-1)).toEqual({ FORNAX_STUDIO_ENGINE: 'shared', FORNAX_STUDIO_SERVER_COMMAND: '/app/fornax' })
  })

  it('choosing Shared while held starts the backend again on it, as Start server does', async () => {
    const { call, starts } = setUp()
    await call('studio:shared-hold')
    expect(await call('studio:server-choice-save', 'shared')).toEqual({ choice: 'shared', engine: 'shared', by: 'settings', held: false })
    expect(starts.at(-1)).toEqual({ FORNAX_STUDIO_ENGINE: 'shared', FORNAX_STUDIO_SERVER_COMMAND: '/app/fornax' })
    expect(starts).toHaveLength(2)
  })

  it('isn\'t held when the backend didn\'t start again off the server, which still runs', async () => {
    const { call, sharing } = setUp({ fail: 'Fornax needs Java 25.' })
    expect(await call('studio:shared-hold')).toEqual({ choice: 'shared', engine: 'shared', by: 'settings', held: false, failed: 'Fornax needs Java 25.' })
    expect(sharing.held()).toBe(false)
  })

  it('holds nothing on Private, nor where the environment chose the engine', async () => {
    const priv = setUp({ saved: 'private' })
    expect((await priv.call('studio:shared-hold')).held).toBe(false)
    const env = setUp({ env: { FORNAX_STUDIO_ENGINE: 'shared' } })
    expect((await env.call('studio:shared-hold')).held).toBe(false)
    expect([...priv.starts, ...env.starts]).toEqual([])
  })

  it('saves the choice where the environment chooses the engine, and starts nothing again', async () => {
    const { call, starts } = setUp({ env: { FORNAX_STUDIO_ENGINE: 'server' } })
    expect(await call('studio:server-choice-save', 'private')).toEqual({ choice: 'private', engine: 'server', by: 'environment', held: false })
    expect(starts).toEqual([])
  })

  it('says why, when the backend didn\'t start again, keeping the choice made', async () => {
    const { call } = setUp({ fail: 'Fornax needs Java 25.' })
    expect(await call('studio:server-choice-save', 'private'))
      .toEqual({ choice: 'private', engine: 'studio', by: 'settings', held: false, failed: 'Fornax needs Java 25.' })
  })

  it('makes one change at a time: a second waits for the first', async () => {
    const ipcMain = fakeIpc()
    const order = []
    let release
    const first = new Promise(resolve => { release = resolve })
    let n = 0
    serverChoice({ dir: dir(), env: {}, ipcMain, fromStudio, restart: async () => {
      const i = ++n
      order.push(`start ${i}`)
      if (i === 1) await first
      order.push(`done ${i}`)
    } })
    // nothing saved: Private, so Shared then Private each start the backend again
    const a = ipcMain.handlers['studio:server-choice-save'](STUDIO, 'shared')
    const b = ipcMain.handlers['studio:server-choice-save'](STUDIO, 'private')
    await Promise.resolve()
    expect(order).toEqual(['start 1'])
    release()
    await Promise.all([a, b])
    expect(order).toEqual(['start 1', 'done 1', 'start 2', 'done 2'])
  })

  it('answers only Studio\'s own page, and only a choice it knows; null, changing nothing, when it can\'t save', async () => {
    const { d, ipcMain, call, starts } = setUp({ saved: null })
    expect(ipcMain.handlers['studio:server-choice']({})).toBeNull()
    expect(ipcMain.handlers['studio:server-choice-save']({}, 'private')).toBeNull()
    expect(ipcMain.handlers['studio:shared-hold']({})).toBeNull()
    expect(ipcMain.handlers['studio:shared-resume']({})).toBeNull()
    expect(call('studio:server-choice-save', 'Private')).toBeNull()
    expect(fs.existsSync(path.join(d, FILE))).toBe(false)

    const blocked = path.join(dir(), 'not-a-folder')
    fs.writeFileSync(blocked, '')
    const stuck = setUp({ d: blocked, saved: null })
    expect(await stuck.call('studio:server-choice-save', 'shared')).toBeNull()
    expect(stuck.call('studio:server-choice')).toEqual({ choice: 'private', engine: 'studio', by: 'settings', held: false })
    expect([...starts, ...stuck.starts]).toEqual([])
  })
})
