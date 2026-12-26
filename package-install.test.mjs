import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const { installedByPackage } = require('./package-install.cjs')

// A machine in a folder: the app under opt/Fornax Studio and the marker the package writes, as build/linux has it.
let dir, app, marker
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'package-install-'))
  app = path.join(dir, 'opt/Fornax Studio')
  fs.mkdirSync(app, { recursive: true })
  fs.writeFileSync(path.join(app, 'fornax-studio'), '')
  marker = path.join(dir, 'installed-by-package')
})
afterEach(() => fs.rmSync(dir, { recursive: true }))

const write = (manager, { pkg = 'fornax-studio', prefix = app } = {}) =>
  fs.writeFileSync(marker, `# a comment=not a field\nmanager=${manager}\npackage=${pkg}\nprefix=${prefix}\n`)
const ask = (over = {}) => installedByPackage({ file: marker, execPath: path.join(app, 'fornax-studio'), platform: 'linux', ...over })

describe('installedByPackage', () => {
  it('names dnf or apt when the marker is for this package and holds the running app', () => {
    write('dnf'); expect(ask()).toBe('dnf')
    write('apt'); expect(ask()).toBe('apt')
  })
  it('reads the build/linux markers the packages carry', () => {
    for (const [ext, manager] of [['rpm', 'dnf'], ['deb', 'apt']]) {
      const text = fs.readFileSync(`build/linux/installed-by-package.${ext}`, 'utf8').replace('/opt/Fornax Studio', app)
      fs.writeFileSync(marker, text)
      expect(ask(), ext).toBe(manager)
    }
  })
  it('is null without a marker, off Linux, or for another package or manager', () => {
    expect(ask()).toBeNull()
    write('dnf'); expect(ask({ platform: 'darwin' })).toBeNull()
    write('dnf', { pkg: 'drivine-studio' }); expect(ask()).toBeNull()
    write('snap'); expect(ask()).toBeNull()
    fs.writeFileSync(marker, 'manager=dnf\npackage=fornax-studio\n'); expect(ask()).toBeNull()
  })
  it('is null for a copy of the app outside the prefix, or a prefix that only starts the same', () => {
    write('dnf')
    const other = path.join(dir, 'opt/Fornax Studio copy')
    fs.mkdirSync(other)
    expect(ask({ execPath: path.join(other, 'fornax-studio') })).toBeNull()
    write('dnf', { prefix: path.join(dir, 'missing') }); expect(ask()).toBeNull()
  })
  it('follows links: the app reached through one is still the packaged one', () => {
    write('dnf')
    const link = path.join(dir, 'link')
    fs.symlinkSync(app, link)
    expect(ask({ execPath: path.join(link, 'fornax-studio') })).toBe('dnf')
    write('dnf', { prefix: link + '/' }); expect(ask()).toBe('dnf')  // the prefix itself a link, with a trailing slash
  })
})
