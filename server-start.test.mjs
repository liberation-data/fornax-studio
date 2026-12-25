import { createServer } from 'node:http'
import { describe, expect, it } from 'vitest'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const require = createRequire(import.meta.url)
const { answers, waitForServer, backendCommand, keptFromKiln, utf8Locale } = require('./server-start.cjs')

describe('backendCommand', () => {
  it('runs the jar the app ships, with its native libraries, on java from JAVA_HOME', () => {
    const c = backendCommand({
      env: { JAVA_HOME: '/jdk', HF_HUB_CACHE: '/hf' }, roots: ['/res', '/app'], port: 5191, parentPid: 42,
      exists: p => p === '/app/server/fornax-studio-server.jar',
    })
    expect(c.command).toBe('/jdk/bin/java')
    expect(c.args).toEqual([
      '--enable-native-access=ALL-UNNAMED', '-Djava.awt.headless=true', '-Dfornax.library.path=/app/server/native', '-jar', '/app/server/fornax-studio-server.jar',
    ])
    expect(c.env).toMatchObject({ FORNAX_STUDIO_PORT: '5191', FORNAX_STUDIO_PARENT_PID: '42', HF_HUB_CACHE: '/hf', GGML_VK_MAX_NODES_PER_SUBMIT: '8' })
  })

  it('passes the launch\'s secret in the environment, never on the command line', () => {
    const c = backendCommand({ env: {}, roots: ['/app'], port: 1, parentPid: 1, secret: 's3cret', exists: p => p.endsWith('.jar') })
    expect(c.env.FORNAX_STUDIO_SECRET).toBe('s3cret')
    expect(c.args.join(' ')).not.toContain('s3cret')
    expect(backendCommand({ env: {}, roots: ['/app'], port: 1, parentPid: 1, exists: p => p.endsWith('.jar') }).env.FORNAX_STUDIO_SECRET).toBeUndefined()
  })

  it('passes FORNAX_STUDIO_ENGINE on, and sets no FORNAX_SERVER of its own (fornax4j#728)', () => {
    const c = backendCommand({ env: { FORNAX_STUDIO_ENGINE: 'server' }, roots: ['/app'], port: 1, parentPid: 1, exists: p => p.endsWith('.jar') })
    expect(c.env.FORNAX_STUDIO_ENGINE).toBe('server')
    expect(c.env).not.toHaveProperty('FORNAX_SERVER')
    expect(backendCommand({ env: {}, roots: ['/app'], port: 1, parentPid: 1, exists: p => p.endsWith('.jar') }).env).not.toHaveProperty('FORNAX_STUDIO_ENGINE')
  })

  it('keeps a GGML_VK_MAX_NODES_PER_SUBMIT of the environment\'s own', () => {
    const c = backendCommand({ env: { GGML_VK_MAX_NODES_PER_SUBMIT: '100' }, roots: ['/app'], port: 1, parentPid: 1, exists: p => p.endsWith('.jar') })
    expect(c.env.GGML_VK_MAX_NODES_PER_SUBMIT).toBe('100')
  })

  it('prefers the packaged resources, and what the environment names', () => {
    const packaged = backendCommand({ env: { JAVA_HOME: '/jdk' }, roots: ['/res', '/app'], port: 1, parentPid: 1, exists: () => true })
    expect(packaged.args.at(-1)).toBe('/res/server/fornax-studio-server.jar')
    expect(packaged.command).toBe('/res/server/jre/bin/java')
    const named = backendCommand({
      env: { FORNAX_STUDIO_JAR: '/k.jar', FORNAX_LIBRARY_PATH: '/libs', FORNAX_STUDIO_JAVA: '/j25/java' }, roots: [], port: 1, parentPid: 1, exists: () => false,
    })
    expect(named.command).toBe('/j25/java')
    expect(named.args).toContain('-Dfornax.library.path=/libs')
    // Fornax refuses a relative one
    const relative = backendCommand({ env: { FORNAX_STUDIO_JAR: 'out/k.jar' }, roots: [], port: 1, parentPid: 1, exists: () => false })
    expect(relative.args).toContain(`-Dfornax.library.path=${process.cwd()}/out/native`)
    expect(named.args.at(-1)).toBe('/k.jar')
    // the child's own variable too, every entry of it: Fornax reads both, and refuses them all if one is relative
    const relativeLibs = backendCommand({ env: { FORNAX_STUDIO_JAR: '/k.jar', FORNAX_LIBRARY_PATH: `libs${path.delimiter}/b` }, roots: [], port: 1, parentPid: 1, exists: () => false })
    const full = `${process.cwd()}/libs${path.delimiter}/b`
    expect(relativeLibs.args).toContain(`-Dfornax.library.path=${full}`)
    expect(relativeLibs.env.FORNAX_LIBRARY_PATH).toBe(full)
  })

  it('runs FORNAX_STUDIO_JAVA before its own Java, as a Desk host’s Java is given', () => {
    const c = backendCommand({ env: { FORNAX_STUDIO_JAVA: '/host/jdk/bin/java', JAVA_HOME: '/jdk' }, roots: ['/res', '/app'], port: 1, parentPid: 1, exists: () => true })
    expect(c.command).toBe('/host/jdk/bin/java')
    expect(c.args.at(-1)).toBe('/res/server/fornax-studio-server.jar')
  })

  it('runs java from the PATH when there is no Java of its own or JAVA_HOME', () => {
    const c = backendCommand({ env: {}, roots: ['/app'], port: 1, parentPid: 1, exists: p => p.endsWith('.jar') })
    expect(c.command).toBe('java')
  })

  it('gives the backend a UTF-8 locale on Linux, so a non-ASCII data folder is a path its JVM can read (#347)', () => {
    const start = (env, platform = 'linux') => backendCommand({ env, roots: ['/app'], port: 1, parentPid: 1, exists: p => p.endsWith('.jar'), platform }).env
    // none, or one that isn't UTF-8: the character set alone becomes C.UTF-8, so the language and number format stay
    for (const env of [{}, { LANG: 'C' }, { LANG: 'de_DE' }, { LC_ALL: '', LANG: 'de_DE.ISO-8859-1' }, { LC_CTYPE: 'de_DE.ISO-8859-1', LANG: 'en_AU.UTF-8' }]) {
      const got = start(env)
      expect(got.LC_CTYPE, JSON.stringify(env)).toBe('C.UTF-8')
      expect(got.LANG, JSON.stringify(env)).toBe(env.LANG)
      expect(got.LC_ALL, JSON.stringify(env)).toBe(env.LC_ALL)
    }
    // LC_ALL overrides LC_CTYPE, so one that isn't UTF-8 is itself replaced
    expect(start({ LC_ALL: 'POSIX', LANG: 'en_US.UTF-8' }).LC_ALL).toBe('C.UTF-8')
    // a UTF-8 one of its own stays as it is, however it is spelled
    for (const env of [{ LANG: 'en_AU.utf8' }, { LANG: 'C', LC_CTYPE: 'C.UTF-8' }, { LC_ALL: 'sr_RS.UTF-8@latin' }, { LC_ALL: '', LANG: 'ca_ES.utf8@valencia' }]) {
      expect(start(env), JSON.stringify(env)).toEqual(expect.objectContaining(env))
      expect(utf8Locale(env, 'linux'), JSON.stringify(env)).toEqual({})
    }
    // "utf8" only counts as the codeset, between the name's first dot and any @modifier
    expect(start({ LANG: 'de_DE@euro.utf8' }).LC_CTYPE).toBe('C.UTF-8')
    // macOS's and Windows's JVMs don't take the path encoding from the locale
    expect(utf8Locale({}, 'darwin')).toEqual({})
    expect(utf8Locale({}, 'win32')).toEqual({})
    expect(utf8Locale({}, 'linux')).toEqual({ LC_CTYPE: 'C.UTF-8' })
  })

  it('says how to build the server when there is none', () => {
    expect(() => backendCommand({ env: {}, roots: ['/app'], port: 1, parentPid: 1, exists: () => false })).toThrow(/npm run server:build/)
  })
})

describe('waitForServer', () => {
  it('resolves once the server answers, and fails at once when it has stopped', async () => {
    const server = createServer((_, res) => res.end('ok')).listen(0)
    await new Promise(r => server.once('listening', r))
    const url = `http://127.0.0.1:${server.address().port}`
    expect(await answers(url)).toBe(true)
    await waitForServer(url, { timeoutMs: 2000 })
    server.close()
    await expect(waitForServer('http://127.0.0.1:9', { timeoutMs: 5000, stopped: () => 'exited with code 1' })).rejects.toThrow('exited with code 1')
  })
})

describe('keptFromKiln', () => {
  const only = (...dirs) => p => dirs.includes(p)
  it('uses the new folder when there is nothing from before the rename', () => {
    expect(keptFromKiln('/h/.fornax-studio', '/h/.kiln-studio', only())).toBe('/h/.fornax-studio')
  })
  it('keeps the Kiln folder when it is the only one', () => {
    expect(keptFromKiln('/h/.fornax-studio', '/h/.kiln-studio', only('/h/.kiln-studio'))).toBe('/h/.kiln-studio')
  })
  it('uses the new folder once it exists', () => {
    expect(keptFromKiln('/h/.fornax-studio', '/h/.kiln-studio', only('/h/.kiln-studio', '/h/.fornax-studio'))).toBe('/h/.fornax-studio')
  })
  it('looks at the disk by default', () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'kept-'))
    fs.mkdirSync(path.join(home, '.kiln-studio'))
    fs.writeFileSync(path.join(home, '.fornax-studio'), '')  // a file, not a folder: not the new home
    expect(keptFromKiln(path.join(home, '.fornax-studio'), path.join(home, '.kiln-studio'))).toBe(path.join(home, '.kiln-studio'))
    fs.rmSync(home, { recursive: true })
  })
})
