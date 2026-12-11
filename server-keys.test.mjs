import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const { newKey, keyLine, localDate, unsafeKeysPath, ensureAppKey, serverKeyIpc } = require('./server-keys.cjs')
const { tokenStore } = require('./hub-token.cjs')

const posix = process.platform !== 'win32'
const fakeSafeStorage = (available = true) => ({
  isEncryptionAvailable: () => available,
  getSelectedStorageBackend: () => (available ? 'gnome_libsecret' : 'basic_text'),
  encryptString: s => Buffer.from([...Buffer.from(s, 'utf8')].map(b => b ^ 0x5a)),
  decryptString: b => Buffer.from([...b].map(x => x ^ 0x5a)).toString('utf8'),
})
/** A private folder (mkdtemp makes it 0700) holding a home and the app's data. */
const setup = (available = true) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'server-keys-'))
  const store = tokenStore({ dir: path.join(root, 'userData'), safeStorage: fakeSafeStorage(available), name: 'server-key.bin' })
  return { root, home: path.join(root, 'home'), store }
}
const sha = key => crypto.createHash('sha256').update(key, 'utf8').digest('hex')
const NOW = new Date(2026, 11, 12, 9, 30)

describe('the key for other apps', () => {
  it('is made as `fornax server keys add` makes one, and its line is the server\'s', () => {
    const key = newKey(() => Buffer.alloc(32, 0xff))
    expect(key).toBe(`fxk_${'_'.repeat(42)}8`)
    expect(newKey()).toMatch(/^fxk_[A-Za-z0-9_-]{43}$/)
    expect(keyLine('fxk_abc', '2026-12-12')).toBe(`studio-apps sha256:${sha('fxk_abc')} created=2026-12-12`)
    expect(localDate(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05')
  })

  it.skipIf(!posix)('makes the home and server folders 0700, the file 0600, and keeps the key only encrypted', () => {
    const { home, store } = setup()
    const r = ensureAppKey({ home, store, now: NOW })
    expect(r).toMatchObject({ written: true, usable: true })
    const file = path.join(home, 'server', 'keys')
    for (const d of [home, path.join(home, 'server')]) expect(fs.statSync(d).mode & 0o777).toBe(0o700)
    expect(fs.statSync(file).mode & 0o777).toBe(0o600)
    const key = store.read()
    expect(key).toMatch(/^fxk_/)
    expect(fs.readFileSync(file, 'utf8')).toBe(`studio-apps sha256:${sha(key)} created=2026-12-12\n`)
    expect(r.says).not.toContain(key)
    expect(fs.readdirSync(path.join(home, 'server'))).toEqual(['keys'])
  })

  it.skipIf(!posix)('keeps the same key, and the file untouched, on the next start', () => {
    const { home, store } = setup()
    ensureAppKey({ home, store, now: NOW })
    const file = path.join(home, 'server', 'keys')
    const before = fs.readFileSync(file, 'utf8')
    const key = store.read()
    const r = ensureAppKey({ home, store, now: new Date(2027, 0, 1) })
    expect(r).toMatchObject({ written: false, usable: true })
    expect(store.read()).toBe(key)
    expect(fs.readFileSync(file, 'utf8')).toBe(before)
  })

  it.skipIf(!posix)('keeps keys others added, and replaces only its own line when the kept key changed', () => {
    const { home, store } = setup()
    fs.mkdirSync(path.join(home, 'server'), { recursive: true, mode: 0o700 })
    const file = path.join(home, 'server', 'keys')
    const theirs = `# mine\nlaptop sha256:${sha('fxk_laptop')} created=2026-11-01\n\nstudio-apps sha256:${sha('fxk_lost')} created=2026-11-02\n`
    fs.writeFileSync(file, theirs, { mode: 0o600 })
    ensureAppKey({ home, store, now: NOW })
    const key = store.read()
    expect(fs.readFileSync(file, 'utf8')).toBe(`# mine\nlaptop sha256:${sha('fxk_laptop')} created=2026-11-01\nstudio-apps sha256:${sha(key)} created=2026-12-12\n`)
  })

  it.skipIf(!posix)('makes a new key when its line is gone, as after `fornax server keys revoke`, never the revoked one', () => {
    const { home, store } = setup()
    ensureAppKey({ home, store, now: NOW })
    const revoked = store.read()
    const file = path.join(home, 'server', 'keys')
    fs.writeFileSync(file, '')
    expect(ensureAppKey({ home, store, now: NOW }).written).toBe(true)
    expect(store.read()).not.toBe(revoked)
    expect(fs.readFileSync(file, 'utf8')).toBe(`studio-apps sha256:${sha(store.read())} created=2026-12-12\n`)
  })

  it.skipIf(!posix)('writes its line again when it has a field the server would refuse, CRLF lines of others kept', () => {
    const { home, store } = setup()
    ensureAppKey({ home, store, now: NOW })
    const key = store.read()
    const file = path.join(home, 'server', 'keys')
    fs.writeFileSync(file, `laptop sha256:${sha('fxk_laptop')} created=2026-11-01\r\nstudio-apps sha256:${sha(key)} created=2026-11-02 extra\r\n`)
    expect(ensureAppKey({ home, store, now: NOW }).written).toBe(true)
    expect(store.read()).toBe(key)
    expect(fs.readFileSync(file, 'utf8')).toBe(`laptop sha256:${sha('fxk_laptop')} created=2026-11-01\nstudio-apps sha256:${sha(key)} created=2026-12-12\n`)
  })

  it.skipIf(!posix)('writes its line again when the name is on a second line too, which the server would refuse', () => {
    const { home, store } = setup()
    ensureAppKey({ home, store, now: NOW })
    const key = store.read()
    const file = path.join(home, 'server', 'keys')
    fs.appendFileSync(file, `studio-apps sha256:${sha('fxk_old')} created=2026-11-02\n`)
    expect(ensureAppKey({ home, store, now: NOW }).written).toBe(true)
    expect(store.read()).toBe(key)
    expect(fs.readFileSync(file, 'utf8')).toBe(`studio-apps sha256:${sha(key)} created=2026-12-12\n`)
  })

  it.skipIf(!posix)('leaves no temporary file, and the keys as they were, when the rename fails', () => {
    const { home, store } = setup()
    const fsImpl = { ...fs, renameSync: () => { throw Object.assign(new Error('no'), { code: 'EXDEV' }) } }
    expect(() => ensureAppKey({ home, store, now: NOW, fsImpl })).toThrow('no')
    expect(fs.readdirSync(path.join(home, 'server'))).toEqual([])
  })

  it('writes nothing, and says so, when there is no keychain', () => {
    const { home, store } = setup(false)
    const r = ensureAppKey({ home, store })
    expect(r).toEqual({ written: false, usable: false, says: expect.stringContaining('no keychain') })
    expect(fs.existsSync(home)).toBe(false)
  })

  it.skipIf(!posix)('never changes a home that is there, and writes no key under one others may write', () => {
    const { home, store } = setup()
    fs.mkdirSync(home)
    fs.chmodSync(home, 0o775)
    const r = ensureAppKey({ home, store })
    expect(r).toMatchObject({ written: false, usable: false })
    expect(r.says).toContain(`chmod go-w '${home}'`)
    expect(fs.statSync(home).mode & 0o777).toBe(0o775)
    expect(fs.existsSync(path.join(home, 'server', 'keys'))).toBe(false)
    expect(store.read()).toBeNull()
  })
})

describe('unsafeKeysPath, as the server checks it', () => {
  const dir = (mode, uid = 1000, kind = 'dir') => ({
    uid, mode, isSymbolicLink: () => kind === 'link', isDirectory: () => kind === 'dir', isFile: () => kind === 'file',
  })
  /** A file system where every path is a root-owned 0755 directory but those given; `p->` is where link p points. */
  const fake = (over = {}) => ({
    lstatSync: p => {
      if (p in over) return over[p]
      if (p === '/h/s/keys') { const e = new Error('no'); e.code = 'ENOENT'; throw e }
      return dir(0o755, 0)
    },
    readlinkSync: p => over[`${p}->`],
  })
  const check = over => unsafeKeysPath('/h/s/keys', { uid: 1000, fsImpl: fake(over), platform: 'linux' })

  it('passes a path of root\'s and the user\'s folders that only they write, with or without the file', () => {
    expect(check({ '/h': dir(0o700) })).toBeNull()
    expect(check({ '/h/s/keys': dir(0o600, 1000, 'file') })).toBeNull()
  })
  it('passes a sticky folder others may write, as /tmp, but not as the file\'s own folder, as the server', () => {
    expect(check({ '/h': dir(0o1777, 0) })).toBeNull()
    expect(check({ '/h/s': dir(0o1777, 0) })).toContain('chmod go-w \'/h/s\'')
  })
  it('refuses a folder its group may write, or someone else\'s', () => {
    expect(check({ '/h': dir(0o775) })).toContain('chmod go-w \'/h\'')
    expect(check({ '/': dir(0o757, 0) })).toContain('/ ')
    expect(check({ '/h/s': dir(0o700, 1001) })).toBe('/h/s belongs to someone else')
  })
  it('refuses a link someone else owns, and follows one of the user\'s name by name, checking each folder on the way', () => {
    expect(check({ '/h': dir(0o777, 1001, 'link') })).toBe('/h is a link someone else owns')
    expect(check({ '/h': dir(0o777, 1000, 'link'), '/h->': '/r/h', '/r/h': dir(0o700) })).toBeNull()
    expect(check({ '/h': dir(0o777, 1000, 'link'), '/h->': '/r/h', '/r/h': dir(0o770) })).toContain('chmod go-w \'/r/h\'')
    expect(check({ '/h': dir(0o777, 1000, 'link'), '/h->': '/r/h', '/r': dir(0o777, 0) })).toContain('chmod go-w \'/r\'')
    expect(check({ '/h': dir(0o777, 1000, 'link'), '/h->': '../r/h', '/r': dir(0o775, 0) })).toContain('chmod go-w \'/r\'')
    expect(check({ '/h': dir(0o777, 1000, 'link'), '/h->': '/' })).toBeNull()
    expect(check({ '/h': dir(0o777, 1000, 'link'), '/h->': '../../h' })).toContain('too many links')
  })
  it('refuses a file others may write, or that isn\'t a regular file', () => {
    expect(check({ '/h/s/keys': dir(0o620, 1000, 'file') })).toContain('chmod go-w \'/h/s/keys\'')
    expect(check({ '/h/s/keys': dir(0o600, 1000, 'link') })).toBe('/h/s/keys isn\'t a regular file')
    expect(check({ '/h/s/keys': dir(0o600, 1001, 'file') })).toBe('/h/s/keys belongs to someone else')
  })
  it('checks nothing on Windows', () => {
    expect(unsafeKeysPath('C:\\h\\keys', { uid: 1, platform: 'win32' })).toBeNull()
  })
})

describe('the key\'s IPC, for Settings', () => {
  const KEY = 'fxk_secret'
  const setup = kept => {
    const handlers = {}
    const copied = []
    serverKeyIpc({
      ipcMain: { handle: (name, fn) => { handlers[name] = fn } }, fromStudio: e => e.ours,
      clipboard: { writeText: t => copied.push(t) }, kept: () => kept,
    })
    return { copied, ask: (name, ours = true) => handlers[name]({ ours }) }
  }
  const store = { read: () => KEY }

  it('tells the studio\'s page whether the server takes the key, and copies it in the main process, never handing it over', () => {
    const { copied, ask } = setup({ usable: true, says: 'Other apps use the key', store })
    expect(ask('studio:server-key')).toEqual({ usable: true, says: 'Other apps use the key' })
    expect(ask('studio:server-key-copy')).toBe(true)
    expect(copied).toEqual([KEY])
  })

  it('answers no other page', () => {
    const { copied, ask } = setup({ usable: true, says: 'x', store })
    expect(ask('studio:server-key', false)).toBeNull()
    expect(ask('studio:server-key-copy', false)).toBe(false)
    expect(copied).toEqual([])
  })

  it('has nothing before a start in server mode, and copies nothing the server doesn\'t take', () => {
    const before = setup(null)
    expect(before.ask('studio:server-key')).toBeNull()
    expect(before.ask('studio:server-key-copy')).toBe(false)
    const refused = setup({ usable: false, says: 'No key for other apps: no keychain', store })
    expect(refused.ask('studio:server-key')).toEqual({ usable: false, says: 'No key for other apps: no keychain' })
    expect(refused.ask('studio:server-key-copy')).toBe(false)
    expect(setup({ usable: false, says: 'x', store: null }).ask('studio:server-key-copy')).toBe(false)
    expect([...before.copied, ...refused.copied]).toEqual([])
  })
})
