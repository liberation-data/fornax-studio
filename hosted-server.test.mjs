import { spawn } from 'node:child_process'
import { createHmac, randomBytes } from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { PassThrough } from 'node:stream'
import { createRequire } from 'node:module'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const { LaunchError, parseLaunch, readLine, cookieValues, createGate, redact, SESSION_COOKIE } = require('./hosted-server.cjs')
const { backendEnv } = require('./desk-server.cjs')
const desk = require('@liberation-data/desk/backend')

// Desk's test vector (README, "A hosted app's backend").
const SECRET = 'BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc'
const CHALLENGE = 'AAECAwQFBgcICQoLDA0ODw.zQw3csr8rrxwtjPoKo_8-sc6u8YnQhMmfNBtE2saLyQ'
const ANSWER = 'i9qQf_yXB0RtVttuXfjE1AiDBdYA39vQ2ZnLazHi2pM'
const KEY = 'k'.repeat(43)

const launch = (over = {}) => ({
  schema: 1,
  deskSession: { secret: SECRET, workspace: 'fornax-studio', origin: 'http://127.0.0.1:47213' },
  listen: { host: '127.0.0.1', port: 47213 },
  fornax: { origin: 'http://127.0.0.1:47214', key: KEY },
  dataDir: '/data/fornax-studio',
  ...over,
})

describe('the launch message', () => {
  it('gives the secret, the origin, the host’s server and the data folder', () => {
    expect(parseLaunch(JSON.stringify(launch()))).toEqual({
      secret: SECRET, origin: 'http://127.0.0.1:47213', port: 47213, fornax: { origin: 'http://127.0.0.1:47214', key: KEY }, dataDir: '/data/fornax-studio',
    })
    expect(parseLaunch(JSON.stringify(launch({ fornax: null }))).fornax).toBeNull()
  })

  it('refuses anything else, saying what without a secret', () => {
    const bad = [
      'not json', 'null', JSON.stringify(launch({ schema: 2 })),
      JSON.stringify(launch({ listen: { host: '0.0.0.0', port: 47213 } })), JSON.stringify(launch({ listen: { host: '127.0.0.1', port: 0 } })),
      JSON.stringify(launch({ deskSession: { secret: 'short', workspace: 'fornax-studio', origin: 'http://127.0.0.1:47213' } })),
      JSON.stringify(launch({ deskSession: { secret: SECRET, workspace: 'console', origin: 'http://127.0.0.1:47213' } })),
      JSON.stringify(launch({ deskSession: { secret: SECRET, workspace: 'fornax-studio', origin: 'http://localhost:47213' } })),
      JSON.stringify(launch({ fornax: { origin: 'http://user:pw@127.0.0.1:1', key: KEY } })),
      JSON.stringify(launch({ fornax: { origin: 'http://127.0.0.1:1/path', key: KEY } })),
      JSON.stringify(launch({ fornax: { origin: 'file:///x', key: KEY } })),
      JSON.stringify(launch({ fornax: { origin: 'http://127.0.0.1:1', key: 'short' } })),
      JSON.stringify(launch({ dataDir: 'relative' })),
    ]
    for (const line of bad) {
      let error
      try {
        parseLaunch(line)
      } catch (e) {
        error = e
      }
      expect(error, line).toBeInstanceOf(LaunchError)
      expect(error.message).not.toContain(SECRET)
      expect(error.message).not.toContain(KEY)
    }
  })

  it('names the host’s Java, if it gives one', () => {
    expect(parseLaunch(JSON.stringify(launch()))).not.toHaveProperty('java')
    expect(parseLaunch(JSON.stringify(launch({ java: null })))).not.toHaveProperty('java')
    expect(parseLaunch(JSON.stringify(launch({ java: '/opt/jdk-25/bin/java' }))).java).toBe('/opt/jdk-25/bin/java')
  })

  it('refuses a java that isn’t an absolute path, saying what it must be', () => {
    const { feature } = JSON.parse(fs.readFileSync('package.json', 'utf8')).deskHost.hostJava
    for (const java of ['bin/java', 'java', '', 25, true, {}, ['/opt/jdk/bin/java'], '/opt/jdk\u0000/bin/java', '/opt/jdk\n/bin/java', '/opt/jdk\u007f/bin/java', '/opt/jdk\u0085/bin/java', '/opt/jdk\u2028/bin/java', '/opt/jdk\u2029/bin/java']) {
      expect(() => parseLaunch(JSON.stringify(launch({ java }))), JSON.stringify(java))
        .toThrow(new LaunchError(`java must be an absolute path to a Java of at least ${feature}.`))
    }
  })

  describe('naming the shared server (#343)', () => {
    let dir
    beforeAll(() => {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-shared-'))
      fs.writeFileSync(path.join(dir, 'fornax'), '#!/bin/sh\n')
      fs.mkdirSync(path.join(dir, 'folder'))
      fs.symlinkSync(path.join(dir, 'fornax'), path.join(dir, 'link'))
      // A regular file whose name, stripped as the backend strips FORNAX_STUDIO_SERVER_COMMAND, is the symlink.
      fs.writeFileSync(path.join(dir, 'link '), '#!/bin/sh\n')
    })
    afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))

    it('gives the shared engine, with the host’s launcher or without one', () => {
      const command = path.join(dir, 'fornax')
      expect(parseLaunch(JSON.stringify(launch({ fornax: { engine: 'shared', serverCommand: command } }))).fornax)
        .toEqual({ engine: 'shared', serverCommand: command })
      expect(parseLaunch(JSON.stringify(launch({ fornax: { engine: 'shared' } }))).fornax).toEqual({ engine: 'shared' })
    })

    it('refuses another engine, a launcher that isn’t an absolute path to a regular file, and any other field, never echoing a value', () => {
      const missing = path.join(dir, 'missing-launcher')
      const cases = [
        [{ engine: 'server' }, 'fornax.engine must be "shared".', 'server'],
        [{ engine: 'Shared' }, 'fornax.engine must be "shared".', 'Shared'],
        [{ engine: null }, 'fornax.engine must be "shared".', null],
        [{ engine: 'shared', serverCommand: 'bin/fornax-relative' }, 'fornax.serverCommand must be an absolute path to a file.', 'fornax-relative'],
        [{ engine: 'shared', serverCommand: missing }, 'fornax.serverCommand must be an absolute path to a file.', 'missing-launcher'],
        [{ engine: 'shared', serverCommand: path.join(dir, 'folder') }, 'fornax.serverCommand must be an absolute path to a file.', dir],
        [{ engine: 'shared', serverCommand: path.join(dir, 'link') }, 'fornax.serverCommand must be an absolute path to a file.', dir],
        [{ engine: 'shared', serverCommand: `${path.join(dir, 'fornax')}\n` }, 'fornax.serverCommand must be an absolute path to a file.', dir],
        [{ engine: 'shared', serverCommand: `${path.join(dir, 'link')} ` }, 'fornax.serverCommand must be an absolute path to a file.', dir],
        [{ engine: 'shared', serverCommand: '' }, 'fornax.serverCommand must be an absolute path to a file.', null],
        [{ engine: 'shared', serverCommand: null }, 'fornax.serverCommand must be an absolute path to a file.', null],
        [{ engine: 'shared', serverCommand: 7 }, 'fornax.serverCommand must be an absolute path to a file.', null],
        [{ engine: 'shared', origin: 'http://127.0.0.1:47214' }, 'fornax with engine "shared" takes only engine and serverCommand.', '47214'],
        [{ engine: 'shared', key: KEY }, 'fornax with engine "shared" takes only engine and serverCommand.', KEY],
        [{ engine: 'shared', extraFieldName: 'x' }, 'fornax with engine "shared" takes only engine and serverCommand.', 'extraFieldName'],
      ]
      for (const [fornax, reason, value] of cases) {
        const line = JSON.stringify(launch({ fornax }))
        expect(() => parseLaunch(line), line).toThrow(new LaunchError(reason))
        if (value !== null) {
          try { parseLaunch(line) } catch (error) { expect(error.message, line).not.toContain(value) }
        }
      }
    })
  })

  it('is read as one line, leaving the stream open, and no longer than the limit', async () => {
    const stream = new PassThrough()
    const line = readLine(stream)
    stream.write('{"a":')
    stream.write('1}\nmore')
    expect(await line).toBe('{"a":1}')
    expect(stream.writableEnded).toBe(false)
    const long = new PassThrough()
    const tooLong = readLine(long, 10)
    long.write('x'.repeat(11))
    await expect(tooLong).rejects.toBeInstanceOf(LaunchError)
    const closed = new PassThrough()
    const early = readLine(closed)
    closed.end('{')
    await expect(early).rejects.toThrow('stdin closed')
  })
})

describe('the backend’s environment', () => {
  it('places it on the host’s server, never local, with only what it needs', () => {
    const env = backendEnv(parseLaunch(JSON.stringify(launch())), { PATH: '/bin', HOME: '/home/s', FORNAX_STUDIO_SECRET: 'no', HF_TOKEN: 'no' })
    expect(env).toEqual({
      PATH: '/bin', HOME: '/home/s', FORNAX_STUDIO_HOME: '/data/fornax-studio', FORNAX_LOCAL: 'off',
      FORNAX_SERVER: 'http://127.0.0.1:47214', FORNAX_API_KEY: KEY, FORNAX_STUDIO_PLACEMENT: 'provided',
    })
    const off = backendEnv(parseLaunch(JSON.stringify(launch({ fornax: null }))), { PATH: '/bin' })
    expect(off).toEqual({ PATH: '/bin', HOME: '/data/fornax-studio', FORNAX_STUDIO_HOME: '/data/fornax-studio', FORNAX_LOCAL: 'off' })
  })

  it('passes the host’s locale on, for the JVM’s path encoding (#347)', () => {
    const env = backendEnv(parseLaunch(JSON.stringify(launch())), { PATH: '/bin', LANG: 'en_AU.UTF-8', LC_CTYPE: 'C.UTF-8', LC_ALL: '', LC_MESSAGES: 'de_DE.UTF-8' })
    expect(env).toMatchObject({ LANG: 'en_AU.UTF-8', LC_CTYPE: 'C.UTF-8' })
    expect(env).not.toHaveProperty('LC_ALL')
    expect(env).not.toHaveProperty('LC_MESSAGES')
  })

  it('runs it on the host’s Java when the launch names one, and never on one from the host’s environment', () => {
    const base = { PATH: '/bin', FORNAX_STUDIO_JAVA: '/elsewhere/java', JAVA_HOME: '/elsewhere' }
    expect(backendEnv(parseLaunch(JSON.stringify(launch({ java: '/opt/jdk-25/bin/java' }))), base).FORNAX_STUDIO_JAVA).toBe('/opt/jdk-25/bin/java')
    const own = backendEnv(parseLaunch(JSON.stringify(launch())), base)
    expect(own).not.toHaveProperty('FORNAX_STUDIO_JAVA')
    expect(own).not.toHaveProperty('JAVA_HOME')
  })

  it('places it on the shared server, with the host’s launcher when it gives one, and no server or key (#343)', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-shared-'))
    try {
      const command = path.join(dir, 'fornax')
      fs.writeFileSync(command, '#!/bin/sh\n')
      const base = { PATH: '/bin', HOME: '/home/s', FORNAX_SERVER: 'http://elsewhere:1', FORNAX_API_KEY: KEY, FORNAX_STUDIO_SERVER_COMMAND: '/elsewhere/fornax' }
      expect(backendEnv(parseLaunch(JSON.stringify(launch({ fornax: { engine: 'shared', serverCommand: command } }))), base)).toEqual({
        PATH: '/bin', HOME: '/home/s', FORNAX_STUDIO_HOME: '/data/fornax-studio', FORNAX_LOCAL: 'off',
        FORNAX_STUDIO_ENGINE: 'shared', FORNAX_STUDIO_SERVER_COMMAND: command,
      })
      expect(backendEnv(parseLaunch(JSON.stringify(launch({ fornax: { engine: 'shared' } }))), base)).toEqual({
        PATH: '/bin', HOME: '/home/s', FORNAX_STUDIO_HOME: '/data/fornax-studio', FORNAX_LOCAL: 'off', FORNAX_STUDIO_ENGINE: 'shared',
      })
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it('never runs its models in a server of its own, whatever the host’s environment says (fornax4j#728)', () => {
    for (const fornax of [undefined, null]) {
      const env = backendEnv(parseLaunch(JSON.stringify(launch(fornax === null ? { fornax } : {}))), { PATH: '/bin', FORNAX_STUDIO_ENGINE: 'server' })
      expect(env).not.toHaveProperty('FORNAX_STUDIO_ENGINE')
      expect(env.FORNAX_LOCAL).toBe('off')
    }
  })
})

describe('the lease', () => {
  /**
   * desk-server.cjs copied into dir, with a stand-in Next build whose prepare() never ends, so it stays up waiting with its
   * backend running, whether or not this checkout has been built: without a build it would fail just after starting the
   * backend, and could kill it before the backend had done anything.
   */
  const waitingDeskServer = dir => {
    for (const file of ['desk-server.cjs', 'hosted-server.cjs', 'server-start.cjs']) fs.copyFileSync(file, path.join(dir, file))
    fs.mkdirSync(path.join(dir, '.next'))
    fs.writeFileSync(path.join(dir, '.next', 'required-server-files.json'), '{"config":{}}')
    fs.mkdirSync(path.join(dir, 'node_modules', 'next'), { recursive: true })
    fs.writeFileSync(path.join(dir, 'node_modules', 'next', 'index.js'), 'module.exports = () => ({ prepare: () => new Promise(() => {}) })\n')
    return path.join(dir, 'desk-server.cjs')
  }
  const alive = pid => {
    try {
      process.kill(pid, 0)
      return true
    } catch {
      return false
    }
  }

  it('ends with stdin even while the backend is still starting, and takes the backend with it', async () => {
    // A backend (a stand-in for java on the PATH) that starts and never answers, so desk-server is still waiting for it.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desk-server-'))
    fs.writeFileSync(path.join(dir, 'java'), '#!/bin/sh\necho $$ > "$FORNAX_STUDIO_HOME/backend.pid"\nexec sleep 600\n', { mode: 0o755 })
    const child = spawn(process.execPath, [waitingDeskServer(dir)], {
      env: { PATH: `${dir}${path.delimiter}${process.env.PATH}`, HOME: dir, FORNAX_STUDIO_JAR: path.join(dir, 'none.jar') },
      stdio: ['pipe', 'ignore', 'ignore'],
    })
    const exited = new Promise(resolve => child.on('exit', resolve))
    const port = 40000 + Math.floor(Math.random() * 20000)
    child.stdin.write(`${JSON.stringify(launch({
      deskSession: { secret: SECRET, workspace: 'fornax-studio', origin: `http://127.0.0.1:${port}` }, listen: { host: '127.0.0.1', port }, fornax: null, dataDir: dir,
    }))}\n`)
    const pidFile = path.join(dir, 'backend.pid')
    for (let i = 0; i < 100 && !fs.existsSync(pidFile); i++) await new Promise(resolve => setTimeout(resolve, 50))
    const pid = Number(fs.readFileSync(pidFile, 'utf8'))
    try {
      child.stdin.end()
      const code = await Promise.race([exited, new Promise(resolve => setTimeout(() => resolve('still running'), 6000))])
      expect(code).not.toBe('still running')
      await new Promise(resolve => setTimeout(resolve, 200))
      expect(alive(pid)).toBe(false)
    } finally {
      child.kill('SIGKILL')
      if (alive(pid)) process.kill(pid, 'SIGKILL')
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }, 10_000)

  it('starts the backend on the launch’s java, which isn’t on the PATH', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desk-server-'))
    const java = path.join(dir, 'host-jdk', 'bin', 'java')
    fs.mkdirSync(path.dirname(java), { recursive: true })
    fs.writeFileSync(java, '#!/bin/sh\necho "$0" > "$FORNAX_STUDIO_HOME/backend.java"\necho $$ > "$FORNAX_STUDIO_HOME/backend.pid"\nexec sleep 600\n', { mode: 0o755 })
    const child = spawn(process.execPath, [waitingDeskServer(dir)], {
      env: { PATH: process.env.PATH, HOME: dir, FORNAX_STUDIO_JAR: path.join(dir, 'none.jar') },
      stdio: ['pipe', 'ignore', 'ignore'],
    })
    const port = 40000 + Math.floor(Math.random() * 20000)
    child.stdin.write(`${JSON.stringify(launch({
      deskSession: { secret: SECRET, workspace: 'fornax-studio', origin: `http://127.0.0.1:${port}` }, listen: { host: '127.0.0.1', port }, fornax: null, dataDir: dir, java,
    }))}\n`)
    const pidFile = path.join(dir, 'backend.pid')
    for (let i = 0; i < 100 && !fs.existsSync(pidFile); i++) await new Promise(resolve => setTimeout(resolve, 50))
    try {
      expect(fs.readFileSync(path.join(dir, 'backend.java'), 'utf8').trim()).toBe(java)
    } finally {
      child.kill('SIGKILL')
      if (fs.existsSync(pidFile) && alive(Number(fs.readFileSync(pidFile, 'utf8')))) process.kill(Number(fs.readFileSync(pidFile, 'utf8')), 'SIGKILL')
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }, 10_000)

  // A real JVM, if there is one here: JAVA_HOME's, or the PATH's. Linux only: elsewhere the JVM doesn't take its path
  // encoding from the locale, and macOS's /usr/bin/java is there even with no JDK.
  const realJava = [process.env.JAVA_HOME && path.join(process.env.JAVA_HOME, 'bin', 'java'), ...(process.env.PATH ?? '').split(path.delimiter).map(d => d && path.join(d, 'java'))]
    .find(p => p && fs.existsSync(p))
  it.skipIf(!realJava || process.platform !== 'linux')('starts a JVM that can use a non-ASCII data folder, from a host with no locale (#347)', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desk-server-'))
    const dataDir = path.join(dir, 'zoë')
    fs.mkdirSync(dataDir)
    // The launch's java runs a probe in place of the backend: it writes into the data folder through Path.of, which a JVM
    // without a UTF-8 locale on Linux refuses.
    fs.writeFileSync(path.join(dir, 'Probe.java'), 'public class Probe { public static void main(String[] a) throws Exception {'
      + ' java.nio.file.Files.writeString(java.nio.file.Path.of(System.getenv("FORNAX_STUDIO_HOME"), "probe"), System.getProperty("sun.jnu.encoding")); } }\n')
    const java = path.join(dir, 'java')
    fs.writeFileSync(java, `#!/bin/sh\nexec "${realJava}" "${path.join(dir, 'Probe.java')}"\n`, { mode: 0o755 })
    const child = spawn(process.execPath, [waitingDeskServer(dir)], {
      env: { PATH: process.env.PATH, HOME: dir, FORNAX_STUDIO_JAR: path.join(dir, 'none.jar') },
      stdio: ['pipe', 'ignore', 'ignore'],
    })
    const port = 40000 + Math.floor(Math.random() * 20000)
    child.stdin.write(`${JSON.stringify(launch({
      deskSession: { secret: SECRET, workspace: 'fornax-studio', origin: `http://127.0.0.1:${port}` }, listen: { host: '127.0.0.1', port }, fornax: null, dataDir, java,
    }))}\n`)
    const probe = path.join(dataDir, 'probe')
    try {
      for (let i = 0; i < 300 && !fs.existsSync(probe); i++) await new Promise(resolve => setTimeout(resolve, 50))
      expect(fs.readFileSync(probe, 'utf8')).toBe('UTF-8')
    } finally {
      child.kill('SIGKILL')
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }, 20_000)

  it('takes the backend with it when Studio fails to start', async () => {
    // desk-server alone, without the Next build beside it, fails just after starting the backend.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desk-server-'))
    for (const file of ['desk-server.cjs', 'hosted-server.cjs', 'server-start.cjs']) fs.copyFileSync(file, path.join(dir, file))
    fs.writeFileSync(path.join(dir, 'java'), '#!/bin/sh\necho $$ > "$FORNAX_STUDIO_HOME/backend.pid"\nexec sleep 600\n', { mode: 0o755 })
    const child = spawn(process.execPath, [path.join(dir, 'desk-server.cjs')], {
      env: { PATH: `${dir}${path.delimiter}${process.env.PATH}`, HOME: dir, FORNAX_STUDIO_JAR: path.join(dir, 'none.jar') },
      stdio: ['pipe', 'ignore', 'ignore'],
    })
    const exited = new Promise(resolve => child.on('exit', resolve))
    child.stdin.write(`${JSON.stringify(launch({ fornax: null, dataDir: dir }))}\n`)
    const pidFile = path.join(dir, 'backend.pid')
    try {
      expect(await exited).toBe(1)
      // A backend killed before it wrote its pid never runs; one that wrote it must be gone.
      await new Promise(resolve => setTimeout(resolve, 500))
      if (fs.existsSync(pidFile)) expect(alive(Number(fs.readFileSync(pidFile, 'utf8')))).toBe(false)
    } finally {
      child.kill('SIGKILL')
      if (fs.existsSync(pidFile) && alive(Number(fs.readFileSync(pidFile, 'utf8')))) process.kill(Number(fs.readFileSync(pidFile, 'utf8')), 'SIGKILL')
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }, 10_000)
})

describe('the gate', () => {
  const PORT_ORIGIN = 'http://127.0.0.1:47213'
  let server
  let base
  const logged = []

  /** A server with the gate in front of a handler that says "next". */
  async function serve() {
    const gate = createGate({ desk, secret: SECRET, origin: PORT_ORIGIN, log: line => logged.push(line) })
    server = http.createServer((req, res) => void gate(req, res).then(go => go && res.end('next')))
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    base = `http://127.0.0.1:${server.address().port}`
  }

  afterEach(() => new Promise(resolve => (server ? server.close(resolve) : resolve())))

  /** A request with the Host the backend answers to, whatever port the test server is on. */
  const ask = (path, { method = 'GET', headers = {}, body } = {}) => new Promise((resolve, reject) => {
    const req = http.request(`${base}${path}`, { method, headers: { Host: '127.0.0.1:47213', ...headers } }, res => {
      let text = ''
      res.setEncoding('utf8')
      res.on('data', chunk => (text += chunk))
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }))
    })
    req.on('error', reject)
    req.end(body)
  })

  const token = (over = {}) => {
    const payload = Buffer.from(JSON.stringify({ w: 'fornax-studio', o: PORT_ORIGIN, e: Date.now() + 30_000, n: randomBytes(16).toString('base64url'), ...over })).toString('base64url')
    return `v1.${payload}.${createHmac('sha256', Buffer.from(SECRET, 'base64url')).update(`v1.${payload}`).digest('base64url')}`
  }

  it('answers Desk’s test vector with exactly its answer, on whatever Next answers', async () => {
    await serve()
    const response = await ask('/', { headers: { 'X-Desk-Challenge': CHALLENGE } })
    expect(response.text).toBe('next')
    expect(response.headers['x-desk-attestation']).toBe(ANSWER)
  })

  it('gives no answer to a wrong mac, an answer offered as a challenge, or two challenges', async () => {
    await serve()
    const wrong = `${CHALLENGE.slice(0, -1)}A`
    for (const headers of [{ 'X-Desk-Challenge': wrong }, { 'X-Desk-Challenge': `AAECAwQFBgcICQoLDA0ODw.${ANSWER}` }, { 'X-Desk-Challenge': [CHALLENGE, CHALLENGE] }]) {
      const response = await ask('/', { headers })
      expect(response.headers['x-desk-attestation']).toBeUndefined()
      expect(response.text).toBe('next')
    }
  })

  it('refuses, unanswered, a request for another Host, or with another Origin on an unsafe method', async () => {
    await serve()
    for (const options of [
      { headers: { Host: 'evil.example:47213', 'X-Desk-Challenge': CHALLENGE } },
      { headers: { Host: '127.0.0.1:1', 'X-Desk-Challenge': CHALLENGE } },
      { method: 'POST', headers: { Origin: 'http://evil.example', 'X-Desk-Challenge': CHALLENGE } },
    ]) {
      const response = await ask('/', options)
      expect(response.status).toBe(403)
      expect(response.headers['x-desk-attestation']).toBeUndefined()
      expect(response.text).toBe('')
    }
  })

  it('answers, attested, an address it can’t read, rather than leaving it to Next', async () => {
    await serve()
    const response = await ask('//[', { headers: { 'X-Desk-Challenge': CHALLENGE } })
    expect(response.status).toBe(400)
    expect(response.headers['x-desk-attestation']).toBe(ANSWER)
    expect(response.text).not.toBe('next')
  })

  it('says nosniff on every reply, its own refusals and Next\'s alike (#352)', async () => {
    await serve()
    const replies = [
      await ask('/'),
      await ask('/', { headers: { Host: 'evil.example:47213' } }),
      await ask('//['),
      await ask('/api/status'),
      await ask('/desk/session'),
      await ask('/desk/session', { method: 'POST', headers: { Origin: PORT_ORIGIN }, body: '{}' }),
    ]
    expect(replies.map(r => r.status)).toEqual([200, 403, 400, 401, 405, 403])
    for (const reply of replies) expect(reply.headers['x-content-type-options']).toBe('nosniff')
  })

  it('keeps /api for a page that has signed in, with the host’s token traded once for a session cookie', async () => {
    await serve()
    expect((await ask('/api/status')).status).toBe(401)
    const t = token()
    const signIn = body => ask('/desk/session', { method: 'POST', headers: { Origin: PORT_ORIGIN, 'Content-Type': 'application/json', 'X-Desk-Challenge': CHALLENGE }, body })
    const signed = await signIn(JSON.stringify({ token: t }))
    expect(signed.status).toBe(204)
    expect(signed.headers['x-desk-attestation']).toBe(ANSWER)
    const cookie = signed.headers['set-cookie'][0]
    expect(cookie).toMatch(new RegExp(`^${SESSION_COOKIE}=[A-Za-z0-9_-]{43}; Path=/; HttpOnly; SameSite=Strict$`))
    const session = cookie.split(';')[0]
    expect((await ask('/api/status', { headers: { Cookie: session } })).text).toBe('next')
    // Any copy that is good lets it in; a stray one alone doesn't.
    expect((await ask('/api/status', { headers: { Cookie: `${SESSION_COOKIE}=stray; ${session}` } })).text).toBe('next')
    expect((await ask('/api/status', { headers: { Cookie: `${SESSION_COOKIE}=stray` } })).status).toBe(401)
    // Next's image optimizer fetches its url through Next's own handler, behind the gate, so it is kept for a session too.
    for (const image of ['/_next/image?url=%2Fapi%2Foutputs%2Fa.png&w=64&q=75', '/_next/image/?url=/api/outputs/a.png&w=64&q=75']) {
      expect((await ask(image)).status).toBe(401)
      expect((await ask(image, { headers: { Cookie: session } })).text).toBe('next')
    }
    // The token is spent; and the page itself is Next's, signed in or not.
    expect((await signIn(JSON.stringify({ token: t }))).status).toBe(403)
    expect((await ask('/')).text).toBe('next')
  })

  it('refuses a sign-in with a token that is not this workspace’s, expired, from another Origin, or not a token, and logs why without it', async () => {
    await serve()
    logged.length = 0
    const post = (body, origin = PORT_ORIGIN) => ask('/desk/session', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body })
    const tokens = [token({ w: 'console' }), token({ o: 'http://127.0.0.1:1' }), token({ e: Date.now() - 1 }), 'v1.x.y']
    for (const t of tokens) expect((await post(JSON.stringify({ token: t }))).status).toBe(403)
    expect((await post('not json')).status).toBe(403)
    // A token sent with no Origin at all is refused too: the gate lets such a POST through, so checkToken must.
    expect((await ask('/desk/session', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: token() }) })).status).toBe(403)
    expect((await post('x'.repeat(5000))).status).toBe(403)
    expect((await ask('/desk/session')).status).toBe(405)
    for (const line of logged) for (const t of tokens) expect(line).not.toContain(t)
    expect(logged.some(line => line.includes('wrong workspace'))).toBe(true)
  })
})

describe('cookies and logs', () => {
  it('reads every copy of the session cookie', () => {
    expect(cookieValues('a=1; fornax_studio_session=x; fornax_studio_session=y', 'fornax_studio_session')).toEqual(['x', 'y'])
    expect(cookieValues(undefined, 'fornax_studio_session')).toEqual([])
  })

  it('takes the secrets out of a line', () => {
    expect(redact([SECRET, KEY, undefined])(`secret ${SECRET} key ${KEY} ok`)).toBe('secret [redacted] key [redacted] ok')
  })
})
