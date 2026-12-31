import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const r = require('./install-record.cjs')

// fornax4j#1457: the account's install record, which fornax-api reads to find Studio's launcher. Every path here is under a
// temporary folder: never the real home.
let tmp
beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'install-record-')) })
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }))

const mode = file => fs.statSync(file).mode & 0o777
const NOW = new Date('2027-01-01T01:02:03Z')

describe('where the account\'s record goes', () => {
  it('is ~/.local/share/fornax/install.json under the account\'s home on Linux and macOS, and nowhere yet on Windows', () => {
    expect(r.recordFile({ platform: 'linux', home: '/home/u' })).toBe('/home/u/.local/share/fornax/install.json')
    expect(r.recordFile({ platform: 'darwin', home: '/Users/u' })).toBe('/Users/u/.local/share/fornax/install.json')
    expect(r.recordFile({ platform: 'win32', home: 'C:\\Users\\u' })).toBeNull()
  })
})

describe('the app folder the launcher depends on', () => {
  it('is the .app bundle on macOS', () => {
    expect(r.appFolder({ platform: 'darwin', root: '/Applications/Fornax Studio.app/Contents/Resources' })).toBe('/Applications/Fornax Studio.app')
    expect(r.appFolder({ platform: 'darwin', root: '/Users/u/Apps/My.app.d/Fornax Studio.app/Contents/Resources' })).toBe('/Users/u/Apps/My.app.d/Fornax Studio.app')
  })
  it('is the folder the app runs from on Linux: its resources folder\'s, an AppImage\'s mount included', () => {
    expect(r.appFolder({ platform: 'linux', root: '/home/u/Fornax Studio/resources' })).toBe('/home/u/Fornax Studio')
    expect(r.appFolder({ platform: 'linux', root: '/tmp/.mount_FornaxAb/resources' })).toBe('/tmp/.mount_FornaxAb')
  })
})

describe('the bundled server\'s version', () => {
  it('is that of the fornax command\'s own jar', () => {
    const lib = path.join(tmp, 'lib')
    fs.mkdirSync(lib)
    for (const jar of ['fornax-api-0.4.14.jar', 'fornax-cli-0.4.14.jar', 'fornax-cli-extras-9.jar', 'xz-1.12.jar']) fs.writeFileSync(path.join(lib, jar), '')
    expect(r.bundledVersion({ lib })).toBe('0.4.14')
  })
  it('is null without one, or without the folder', () => {
    fs.mkdirSync(path.join(tmp, 'lib'))
    expect(r.bundledVersion({ lib: path.join(tmp, 'lib') })).toBeNull()
    expect(r.bundledVersion({ lib: path.join(tmp, 'none') })).toBeNull()
  })
})

describe('writeRecord', () => {
  const record = (over = {}) => r.recordFor({ launcher: '/u/cfg/shared-server/fornax', version: '0.4.14', app: '/Applications/Fornax Studio.app', now: NOW, ...over })
  const file = () => path.join(tmp, 'home', '.local', 'share', 'fornax', 'install.json')

  it('has the fields fornax-api reads, Studio\'s own installedBy, and app', () => {
    expect(record()).toEqual({ format: 1, launcher: '/u/cfg/shared-server/fornax', version: '0.4.14', installedBy: 'fornax-studio',
      app: '/Applications/Fornax Studio.app', installedAt: '2027-01-01T01:02:03.000Z' })
    expect(record({ version: null })).not.toHaveProperty('version')
  })

  it('writes one where there is none: 0644, in folders it makes 0755, and no file left beside it', () => {
    expect(r.writeRecord(file(), record())).toBe('written')
    expect(JSON.parse(fs.readFileSync(file(), 'utf8'))).toEqual(record())
    expect(mode(file())).toBe(0o644)
    for (const dir of ['home', 'home/.local', 'home/.local/share', 'home/.local/share/fornax']) expect(mode(path.join(tmp, dir)), dir).toBe(0o755)
    expect(fs.readdirSync(path.dirname(file()))).toEqual(['install.json'])
  })

  it('makes its folders 0755 whatever the umask', () => {
    const old = process.umask(0o002)
    try { r.writeRecord(file(), record()) } finally { process.umask(old) }
    expect(mode(file())).toBe(0o644)
    expect(mode(path.dirname(file()))).toBe(0o755)
  })

  it('leaves an unchanged record as it is, whatever its time', () => {
    r.writeRecord(file(), record())
    const before = fs.statSync(file())
    expect(r.writeRecord(file(), record({ now: new Date('2027-02-02T00:00:00Z') }))).toBe('unchanged')
    const after = fs.statSync(file())
    expect(after.ino).toBe(before.ino)
    expect(JSON.parse(fs.readFileSync(file(), 'utf8')).installedAt).toBe('2027-01-01T01:02:03.000Z')
  })

  it('replaces its own when it changes: the app moved, or a new version', () => {
    r.writeRecord(file(), record())
    expect(r.writeRecord(file(), record({ app: '/Users/u/Applications/Fornax Studio.app' }))).toBe('written')
    expect(JSON.parse(fs.readFileSync(file(), 'utf8')).app).toBe('/Users/u/Applications/Fornax Studio.app')
    expect(r.writeRecord(file(), record({ version: '0.4.15' }))).toBe('written')
    expect(JSON.parse(fs.readFileSync(file(), 'utf8')).version).toBe('0.4.15')
  })

  it('never replaces another installer\'s record, one it can\'t read, or a link', () => {
    fs.mkdirSync(path.dirname(file()), { recursive: true })
    const theirs = JSON.stringify({ format: 1, launcher: '/home/u/.local/share/fornax/fornax-cli-0.4.12/bin/fornax', version: '0.4.12', installedBy: 'install.sh' })
    for (const content of [theirs, '{not json', JSON.stringify({ format: 1, launcher: '/x' })]) {
      fs.writeFileSync(file(), content)
      expect(r.writeRecord(file(), record()), content).toBe('theirs')
      expect(fs.readFileSync(file(), 'utf8')).toBe(content)
    }
    fs.rmSync(file())
    fs.writeFileSync(path.join(tmp, 'elsewhere.json'), JSON.stringify(record()))
    fs.symlinkSync(path.join(tmp, 'elsewhere.json'), file())
    expect(r.writeRecord(file(), record({ version: '0.4.15' }))).toBe('theirs')
    expect(fs.lstatSync(file()).isSymbolicLink()).toBe(true)
  })

  it('throws when it can\'t write, leaving no temporary file', () => {
    fs.mkdirSync(path.dirname(file()), { recursive: true })
    fs.chmodSync(path.dirname(file()), 0o555)
    try {
      expect(() => r.writeRecord(file(), record())).toThrow()
      expect(fs.readdirSync(path.dirname(file()))).toEqual([])
    } finally { fs.chmodSync(path.dirname(file()), 0o755) }
  })
})

describe('accountRecord: what Studio writes at launch', () => {
  const home = () => path.join(tmp, 'home')
  const cli = () => {
    const lib = path.join(tmp, 'Fornax Studio.app', 'Contents', 'Resources', 'server', 'fornax-cli', 'lib')
    fs.mkdirSync(lib, { recursive: true })
    fs.writeFileSync(path.join(lib, 'fornax-cli-0.4.14.jar'), '')
    return { root: path.join(tmp, 'Fornax Studio.app', 'Contents', 'Resources'), lib }
  }
  const launcher = '/u/cfg/shared-server/fornax'

  it('writes the record naming the launcher, the bundled version and the .app on macOS', () => {
    const done = r.accountRecord({ platform: 'darwin', home: home(), packageManager: null, cli: cli(), launcher, now: NOW })
    expect(done).toMatchObject({ result: 'written', file: path.join(home(), '.local/share/fornax/install.json') })
    expect(JSON.parse(fs.readFileSync(done.file, 'utf8'))).toEqual({ format: 1, launcher, version: '0.4.14', installedBy: 'fornax-studio',
      app: path.join(tmp, 'Fornax Studio.app'), installedAt: NOW.toISOString() })
  })

  it('writes on Linux when no package installed the app', () => {
    expect(r.accountRecord({ platform: 'linux', home: home(), packageManager: null, cli: cli(), launcher, now: NOW }).result).toBe('written')
  })

  it('writes none where a package installed the app, on Windows, or without a launcher', () => {
    for (const given of [{ platform: 'linux', packageManager: 'dnf' }, { platform: 'linux', packageManager: 'apt' }, { platform: 'win32', packageManager: null },
      { platform: 'darwin', packageManager: null, launcher: null }]) {
      expect(r.accountRecord({ home: home(), cli: cli(), launcher, now: NOW, ...given }).result, JSON.stringify(given)).toBe('skipped')
    }
    expect(fs.existsSync(path.join(home(), '.local'))).toBe(false)
  })

  it('says why when it can\'t write, rather than throwing', () => {
    fs.writeFileSync(home(), 'a file where the home folder should be')
    const done = r.accountRecord({ platform: 'darwin', home: home(), packageManager: null, cli: cli(), launcher, now: NOW })
    expect(done.result).toBe('failed')
    expect(done.error).toBeTruthy()
  })
})
