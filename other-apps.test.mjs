import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const { otherApps, engineAtStart, backendEnv, savedIn, FILE } = require('./other-apps.cjs')

const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'other-apps-'))
/** An ipcMain that keeps its handlers, so a test can call them as the page would. */
const fakeIpc = () => {
  const handlers = {}
  return { handlers, handle: (channel, fn) => { handlers[channel] = fn } }
}
const STUDIO = { studio: true }
const fromStudio = event => event === STUDIO

describe('engineAtStart', () => {
  it('takes the switch when nothing in the environment chooses', () => {
    expect(engineAtStart({ env: {}, saved: true })).toEqual({ server: true, by: 'settings' })
    expect(engineAtStart({ env: { FORNAX_STUDIO_ENGINE: ' ' }, saved: false })).toEqual({ server: false, by: 'settings' })
  })

  it('lets FORNAX_STUDIO_ENGINE win over the switch, either way, in any case', () => {
    expect(engineAtStart({ env: { FORNAX_STUDIO_ENGINE: 'Server' }, saved: false })).toEqual({ server: true, by: 'environment' })
    expect(engineAtStart({ env: { FORNAX_STUDIO_ENGINE: 'studio' }, saved: true })).toEqual({ server: false, by: 'environment' })
  })

  it('runs no server of Studio\'s own while FORNAX_SERVER names one elsewhere, which the backend refuses beside it', () => {
    expect(engineAtStart({ env: { FORNAX_SERVER: 'http://box:54154' }, saved: true })).toEqual({ server: false, by: 'fornax-server' })
  })
})

describe('backendEnv', () => {
  it('adds FORNAX_STUDIO_ENGINE=server only when the switch chose it, and leaves the rest of the environment', () => {
    expect(backendEnv({ A: '1' }, { server: true, by: 'settings' })).toEqual({ A: '1', FORNAX_STUDIO_ENGINE: 'server' })
    expect(backendEnv({ A: '1' }, { server: false, by: 'settings' })).toEqual({ A: '1' })
    const env = { FORNAX_STUDIO_ENGINE: 'Server' }
    expect(backendEnv(env, { server: true, by: 'environment' })).toBe(env)
  })
})

describe('savedIn', () => {
  it('is off with nothing saved, a file that isn\'t JSON, or anything but on: true', () => {
    const d = dir()
    expect(savedIn(d)).toBe(false)
    fs.writeFileSync(path.join(d, FILE), '{not json')
    expect(savedIn(d)).toBe(false)
    fs.writeFileSync(path.join(d, FILE), JSON.stringify({ on: 'yes' }))
    expect(savedIn(d)).toBe(false)
    fs.writeFileSync(path.join(d, FILE), JSON.stringify({ on: true }))
    expect(savedIn(d)).toBe(true)
  })
})

describe('otherApps', () => {
  it('reads the switch once, for this start, and saves a change for the next one', () => {
    const d = dir()
    const ipcMain = fakeIpc()
    const sharing = otherApps({ dir: d, env: {}, ipcMain, fromStudio })
    expect(sharing.engine).toEqual({ server: false, by: 'settings' })
    expect(ipcMain.handlers['studio:other-apps'](STUDIO)).toEqual({ saved: false, now: false, by: 'settings' })
    expect(ipcMain.handlers['studio:other-apps-save'](STUDIO, true)).toEqual({ saved: true, now: false, by: 'settings' })
    // this start's backend is as it was; the next start's is on
    expect(sharing.backendEnv({})).toEqual({})
    expect(JSON.parse(fs.readFileSync(path.join(d, FILE), 'utf8'))).toEqual({ on: true })
    const next = otherApps({ dir: d, env: {}, ipcMain: fakeIpc(), fromStudio })
    expect(next.backendEnv({})).toEqual({ FORNAX_STUDIO_ENGINE: 'server' })
  })

  it('answers and saves only for Studio\'s own page, and only a true or false', () => {
    const d = dir()
    const ipcMain = fakeIpc()
    otherApps({ dir: d, env: {}, ipcMain, fromStudio })
    expect(ipcMain.handlers['studio:other-apps']({})).toBeNull()
    expect(ipcMain.handlers['studio:other-apps-save']({}, true)).toBeNull()
    expect(ipcMain.handlers['studio:other-apps-save'](STUDIO, 'true')).toBeNull()
    expect(fs.existsSync(path.join(d, FILE))).toBe(false)
  })

  it('says the environment chose, when it did, and still saves the switch', () => {
    const ipcMain = fakeIpc()
    otherApps({ dir: dir(), env: { FORNAX_STUDIO_ENGINE: 'server' }, ipcMain, fromStudio })
    expect(ipcMain.handlers['studio:other-apps-save'](STUDIO, false)).toEqual({ saved: false, now: true, by: 'environment' })
  })

  it('answers null, keeping what was saved, when the file can\'t be written', () => {
    const blocked = path.join(dir(), 'not-a-folder')
    fs.writeFileSync(blocked, '')
    const ipcMain = fakeIpc()
    otherApps({ dir: blocked, env: {}, ipcMain, fromStudio })
    expect(ipcMain.handlers['studio:other-apps-save'](STUDIO, true)).toBeNull()
    expect(ipcMain.handlers['studio:other-apps'](STUDIO)).toEqual({ saved: false, now: false, by: 'settings' })
  })
})
