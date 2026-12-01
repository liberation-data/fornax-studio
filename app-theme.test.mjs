import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const { appTheme, cleanTheme, WALL } = require('./app-theme.cjs')

let dir
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'theme-')) })
afterEach(() => fs.rmSync(dir, { recursive: true }))

function start({ systemDark = false } = {}) {
  const ipcMain = new EventEmitter()
  const nativeTheme = Object.assign(new EventEmitter(), { themeSource: 'system', systemDark })
  Object.defineProperty(nativeTheme, 'shouldUseDarkColors', { get: () => (nativeTheme.themeSource === 'system' ? nativeTheme.systemDark : nativeTheme.themeSource === 'dark') })
  const painted = []
  const theme = appTheme({ dir, nativeTheme, ipcMain, fromStudio: e => e.ours, windows: () => [{ setBackgroundColor: c => painted.push(c) }] })
  return { theme, nativeTheme, painted, say: (t, ours = true) => ipcMain.emit('studio:theme', { ours }, t) }
}

describe('appTheme', () => {
  it('shows the theme chosen in the app\'s own chrome, and starts in it next time', () => {
    const { theme, nativeTheme, painted, say } = start({ systemDark: true })
    expect(theme.background()).toBe(WALL.fornax.dark)
    say({ mode: 'light', palette: 'neutral' })
    expect(nativeTheme.themeSource).toBe('light')
    expect(painted.at(-1)).toBe(WALL.neutral.light)
    const next = start({ systemDark: true })
    expect(next.nativeTheme.themeSource).toBe('light')
    expect(next.theme.background()).toBe(WALL.neutral.light)
  })

  it('follows the system when asked to', () => {
    const { nativeTheme, painted, say } = start()
    say({ mode: 'system', palette: 'neutral' })
    expect(painted.at(-1)).toBe(WALL.neutral.light)
    nativeTheme.systemDark = true
    nativeTheme.emit('updated')
    expect(painted.at(-1)).toBe(WALL.neutral.dark)
  })

  it('takes it from the studio\'s page alone', () => {
    const { nativeTheme, say } = start()
    say({ mode: 'dark', palette: 'neutral' }, false)
    expect(nativeTheme.themeSource).toBe('system')
    expect(fs.existsSync(path.join(dir, 'theme.json'))).toBe(false)
  })

  it('starts in the default when none is kept, or what is kept is not a theme', () => {
    for (const bad of ['', '{', 'null', '{"mode":"x","palette":"constructor"}']) {
      fs.writeFileSync(path.join(dir, 'theme.json'), bad)
      expect(start().theme.background()).toBe(WALL.fornax.light)
    }
    for (const bad of [null, undefined, 7, { mode: '__proto__', palette: [] }]) expect(cleanTheme(bad)).toEqual({ mode: 'system', palette: 'fornax' })
  })

  it('has the same wall as the page', () => {
    const css = fs.readFileSync(path.join(import.meta.dirname, 'src/studio/theme.css'), 'utf8')
    const walls = [...css.matchAll(/--studio-wall: linear-gradient\(180deg, (#[0-9a-f]{6})/g)].map(m => m[1])
    expect(walls).toEqual([WALL.fornax.dark, WALL.neutral.light, WALL.neutral.dark, WALL.neutral.dark])
    expect(WALL.fornax.light).toBe(WALL.fornax.dark)
  })
})
