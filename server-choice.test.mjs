import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const { serverChoice, backendRoutes, savedChoice, engineFor, backendEnv, FILE, OLD_FILE, CHANGED } = require('./server-choice.cjs')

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
/** The backend's routes: each answers what `routes` gives for it (a status and a body, or a throw); records what was asked. */
const fakeBackend = (routes = {}) => {
  const asked = []
  const post = async route => {
    asked.push(route)
    const answer = typeof routes[route] === 'function' ? await routes[route]() : routes[route]
    if (answer instanceof Error) throw answer
    const { status = 200, body = {} } = answer ?? { status: 404 }
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  }
  return { asked, post }
}
/** Windows that note what they are sent. */
const fakeWindows = () => {
  const sent = []
  return { sent, windows: () => [{ webContents: { send: (channel, s) => sent.push([channel, s]) } }] }
}
const STOPPED = { status: 200, body: { outcome: 'stopped', pid: 4242, reason: 'stopped it through its user unit' } }
const STARTED = { status: 200, body: { outcome: 'started', reason: 'started it' } }
/** The choice, on a folder where `saved` is saved (null: nothing saved, so the default, Private). */
const setUp = ({ d = dir(), env = {}, fail = null, saved = 'shared', routes = { '/api/server/stop': STOPPED, '/api/server/start': STARTED } } = {}) => {
  if (saved) fs.writeFileSync(path.join(d, FILE), JSON.stringify({ choice: saved }))
  const ipcMain = fakeIpc()
  const box = {}
  const r = fakeRestart(box, { fail })
  const backend = fakeBackend(routes)
  const w = fakeWindows()
  box.sharing = serverChoice({ dir: d, env, ipcMain, fromStudio, restart: r.restart, post: backend.post, windows: w.windows })
  return { d, ipcMain, sharing: box.sharing, starts: r.starts, asked: backend.asked, sent: w.sent, call: (channel, ...args) => ipcMain.handlers[channel](STUDIO, ...args) }
}
/** The state without its count of changes. */
const plain = s => {
  const { seq, ...rest } = s
  return rest
}
const at = (s = {}) => ({ choice: 'shared', engine: 'shared', by: 'settings', busy: false, message: '', ...s })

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

  it('leaves the environment as it is when it chose', () => {
    const env = { FORNAX_STUDIO_ENGINE: 'Server' }
    expect(backendEnv(env, { engine: 'server', by: 'environment' }, { serverCommand: '/app/fornax' })).toBe(env)
  })
})

describe('backendRoutes', () => {
  /** A fetch that notes what it was asked, and answers `answer` (a status and a raw body, or a throw). */
  const fakeFetch = answer => {
    const asked = []
    const fetch = async (url, init) => {
      asked.push({ url, method: init.method, headers: init.headers, limited: init.signal instanceof AbortSignal })
      if (answer instanceof Error) throw answer
      return new Response(answer.body, { status: answer.status ?? 200 })
    }
    return { asked, fetch }
  }
  const routes = (answer, secret = 's3cret') => {
    const f = fakeFetch(answer)
    return { asked: f.asked, ...backendRoutes({ url: () => 'http://127.0.0.1:5191', secret, fetch: f.fetch }) }
  }

  it('posts a route to the backend named now, with the secret and a time limit, and answers its Response', async () => {
    const r = routes({ body: '{"outcome":"stopped"}' })
    const res = await r.post('/api/server/stop')
    expect(await res.json()).toEqual({ outcome: 'stopped' })
    expect(r.asked).toEqual([{ url: 'http://127.0.0.1:5191/api/server/stop', method: 'POST', headers: { 'x-fornax-studio-secret': 's3cret' }, limited: true }])
    const dev = routes({ body: '{}' }, null)
    await dev.post('/api/server/start')
    expect(dev.asked[0].headers).toEqual({})
  })
})

describe('serverChoice', () => {
  it('starts on Studio\'s own with nothing saved, and on Shared once Other apps\' switch was on', () => {
    expect(plain(setUp({ saved: null }).call('studio:server-choice'))).toEqual(at({ choice: 'private', engine: 'studio' }))
    const d = dir()
    fs.writeFileSync(path.join(d, OLD_FILE), JSON.stringify({ on: true }))
    expect(plain(setUp({ d, saved: null }).call('studio:server-choice'))).toEqual(at())
  })

  it('switches at once: saves the choice and starts the backend again with the other engine, saying so', async () => {
    const { d, call, sharing, starts } = setUp()
    expect(plain(await call('studio:server-choice-save', 'private'))).toEqual(at({ choice: 'private', engine: 'studio', message: 'Now using Studio’s own server' }))
    expect(starts).toEqual([{ FORNAX_STUDIO_ENGINE: 'studio' }])
    expect(JSON.parse(fs.readFileSync(path.join(d, FILE), 'utf8'))).toEqual({ choice: 'private' })
    expect(sharing.current()).toEqual({ engine: 'studio', by: 'settings' })
    expect(plain(await call('studio:server-choice-save', 'shared'))).toEqual(at({ message: 'Now using the shared server' }))
    expect(starts[1]).toEqual({ FORNAX_STUDIO_ENGINE: 'shared', FORNAX_STUDIO_SERVER_COMMAND: '/app/fornax' })
  })

  it('sends every window each change, busy from the moment it is asked until it is over, newest last', async () => {
    const { call, sent } = setUp()
    const done = call('studio:server-choice-save', 'private')
    expect(sent.map(([channel]) => channel)).toEqual([CHANGED])
    expect(sent[0][1]).toMatchObject({ busy: true, message: '' })
    const answer = await done
    expect(sent.map(([, s]) => [s.busy, s.message])).toEqual([
      [true, ''], [true, 'Switching to Studio’s own server…'], [true, 'Now using Studio’s own server'], [false, 'Now using Studio’s own server'],
    ])
    expect(sent.map(([, s]) => s.seq)).toEqual([1, 2, 3, 4])
    expect(answer).toEqual(sent.at(-1)[1])
  })

  it('starts nothing again for the choice already running', async () => {
    const { call, starts } = setUp()
    expect(plain(await call('studio:server-choice-save', 'shared'))).toEqual(at())
    expect(starts).toEqual([])
  })

  it('Stop server asks the backend to stop the shared server, and says what it did; Start server asks it to start it again', async () => {
    const { call, asked, starts } = setUp()
    expect(plain(await call('studio:shared-stop'))).toEqual(at({ message: 'Stopped the shared server (pid 4242).' }))
    expect(plain(await call('studio:shared-start'))).toEqual(at({ message: 'Started the shared server.' }))
    // the app keeps no copy of whether it is stopped: each is asked again, and the backend's routes are safe to repeat
    await call('studio:shared-start')
    await call('studio:shared-stop')
    expect(asked).toEqual(['/api/server/stop', '/api/server/start', '/api/server/start', '/api/server/stop'])
    // the backend holds itself: it is never started again for either
    expect(starts).toEqual([])
  })

  it('says each outcome of the stop route', async () => {
    const stop = async body => {
      const { call } = setUp({ routes: { '/api/server/stop': { status: 200, body } } })
      return (await call('studio:shared-stop')).message
    }
    expect(await stop({ outcome: 'stopped', pid: null, reason: '' })).toBe('Stopped the shared server.')
    expect(await stop({ outcome: 'not_running', pid: null, reason: 'no shared server runs' })).toBe('The shared server wasn’t running.')
    expect(await stop({ outcome: 'could_not_stop', pid: 4242, reason: 'systemctl refused' })).toBe('Couldn’t stop the shared server: systemctl refused. It still runs; try Stop server again.')
    // A reason is ended once: none, one ended already (inside a quote or bracket too), or one with a line end after it.
    for (const [reason, said] of [['', '.'], ['refused.', ': refused.'], ['it said “no.”', ': it said “no.”'],
      ['refused (see the log.)', ': refused (see the log.)'], ['refused (busy)', ': refused (busy).'], ['refused\n', ': refused.']]) {
      expect(await stop({ outcome: 'could_not_stop', pid: 4242, reason })).toBe(`Couldn’t stop the shared server${said} It still runs; try Stop server again.`)
    }
    const odd = setUp({ routes: { '/api/server/stop': { status: 403, body: { error: { code: 7 } } } } })
    expect((await odd.call('studio:shared-stop')).message).toBe('Couldn’t stop the shared server. It still runs; try Stop server again.')
    expect(await stop({ outcome: 'gone fishing' })).toBe('Studio couldn’t tell whether the shared server stopped: the backend’s answer wasn’t one Studio knows.')
  })

  it('a backend without the stop route couldn\'t stop it, and says so; one that failed, or didn\'t answer, Studio can\'t tell', async () => {
    const missing = setUp({ routes: {} })
    expect(plain(await missing.call('studio:shared-stop')))
      .toEqual(at({ message: 'Couldn’t stop the shared server: this Studio’s backend is too old to stop it. A newer Fornax4j Studio can.' }))
    const refused = setUp({ routes: { '/api/server/stop': { status: 500, body: { error: 'boom' } } } })
    expect((await refused.call('studio:shared-stop')).message).toBe('Studio couldn’t tell whether the shared server stopped: boom')
    const turned = setUp({ routes: { '/api/server/stop': { status: 403, body: { error: 'only Fornax4j Studio may call this server (no studio secret)' } } } })
    expect((await turned.call('studio:shared-stop')).message).toBe('Couldn’t stop the shared server: only Fornax4j Studio may call this server (no studio secret). It still runs; try Stop server again.')
    const turnedBare = setUp({ routes: { '/api/server/start': { status: 403, body: null } } })
    expect((await turnedBare.call('studio:shared-start')).message).toBe('Couldn’t start the shared server: the backend refused the call (HTTP 403). Try Start server again.')
    const bare = setUp({ routes: { '/api/server/stop': { status: 502, body: null } } })
    expect((await bare.call('studio:shared-stop')).message).toBe('Studio couldn’t tell whether the shared server stopped: the backend answered HTTP 502.')
    const down = setUp({ routes: { '/api/server/stop': new Error('The operation was aborted due to timeout') } })
    expect(plain(await down.call('studio:shared-stop'))).toEqual(at({
      message: 'Studio couldn’t tell whether the shared server stopped: the backend didn’t answer (The operation was aborted due to timeout).',
    }))
  })

  it('says each outcome of the start route, and a backend without it plainly', async () => {
    const start = async answer => {
      const { call } = setUp({ routes: { '/api/server/stop': STOPPED, '/api/server/start': answer } })
      await call('studio:shared-stop')
      const s = await call('studio:shared-start')
      return [s.busy, s.message]
    }
    expect(await start({ body: { outcome: 'found', reason: '' } })).toEqual([false, 'The shared server was running already. Studio uses it again.'])
    expect(await start({ body: { outcome: 'joined', reason: '' } })).toEqual([false, 'Studio joined the shared server again.'])
    expect(await start({ body: { outcome: 'could_not_start', reason: 'no fornax launcher' } })).toEqual([false, 'Couldn’t start the shared server: no fornax launcher. Try Start server again.'])
    expect(await start(undefined)).toEqual([false, 'Couldn’t start the shared server: the backend has no route to start it (HTTP 404).'])
    expect(await start(new Error('timed out'))).toEqual([false, 'Studio couldn’t tell whether the shared server started: the backend didn’t answer (timed out).'])
    expect(await start({ body: { outcome: 'gone fishing' } })).toEqual([false, 'Studio couldn’t tell whether the shared server started: the backend’s answer wasn’t one Studio knows.'])
  })

  it('stops and starts nothing on Private, nor where the environment chose the engine', async () => {
    const priv = setUp({ saved: 'private' })
    expect((await priv.call('studio:shared-stop')).message).toBe('')
    const env = setUp({ env: { FORNAX_STUDIO_ENGINE: 'shared' } })
    expect((await env.call('studio:shared-start')).message).toBe('')
    expect([...priv.asked, ...env.asked]).toEqual([])
  })

  it('switching to Private with the shared server stopped starts the backend again, out of join-only, and leaves the server stopped', async () => {
    const { call, starts, asked } = setUp()
    await call('studio:shared-stop')
    expect(plain(await call('studio:server-choice-save', 'private'))).toEqual(at({ choice: 'private', engine: 'studio', message: 'Now using Studio’s own server' }))
    expect(starts).toEqual([{ FORNAX_STUDIO_ENGINE: 'studio' }])
    // a late Start server, from a window that hadn't heard, asks nothing
    await call('studio:shared-start')
    expect(asked).toEqual(['/api/server/stop'])
  })

  it('saves the choice where the environment chooses the engine, and starts nothing again', async () => {
    const { call, starts } = setUp({ env: { FORNAX_STUDIO_ENGINE: 'server' } })
    expect(plain(await call('studio:server-choice-save', 'private')))
      .toEqual(at({ choice: 'private', engine: 'server', by: 'environment', message: 'Saved, for when FORNAX_STUDIO_ENGINE is unset.' }))
    expect(starts).toEqual([])
  })

  it('says why, when the backend didn\'t start again, keeping the choice made', async () => {
    const { call } = setUp({ fail: 'Fornax needs Java 25.' })
    expect(plain(await call('studio:server-choice-save', 'private'))).toEqual(at({
      choice: 'private', engine: 'studio', message: 'Studio’s backend didn’t start again: Fornax needs Java 25. The Logs window has more.',
    }))
  })

  it('makes one change at a time: a second waits for the first', async () => {
    const ipcMain = fakeIpc()
    const order = []
    let release
    const first = new Promise(resolve => { release = resolve })
    let n = 0
    serverChoice({ dir: dir(), env: {}, ipcMain, fromStudio, post: async () => new Response('{}'), restart: async () => {
      const i = ++n
      order.push(`start ${i}`)
      if (i === 1) await first
      order.push(`done ${i}`)
    } })
    // nothing saved: Private, so Shared then Private each start the backend again
    const a = ipcMain.handlers['studio:server-choice-save'](STUDIO, 'shared')
    const b = ipcMain.handlers['studio:server-choice-save'](STUDIO, 'private')
    await new Promise(resolve => setTimeout(resolve, 10))
    expect(order).toEqual(['start 1'])
    release()
    await Promise.all([a, b])
    expect(order).toEqual(['start 1', 'done 1', 'start 2', 'done 2'])
  })

  it('a switch asked while the server is stopping waits for the stop, and the state is busy until both are over', async () => {
    let answer
    const stopping = new Promise(resolve => { answer = resolve })
    const { call, starts, sent } = setUp({ routes: { '/api/server/stop': () => stopping } })
    const stop = call('studio:shared-stop')
    const change = call('studio:server-choice-save', 'private')
    await new Promise(resolve => setTimeout(resolve, 10))
    expect(starts).toEqual([])
    expect(sent.at(-1)[1]).toMatchObject({ busy: true, message: 'Stopping the shared server…' })
    answer(STOPPED)
    expect(await stop).toMatchObject({ busy: true, message: 'Stopped the shared server (pid 4242).' })
    expect(plain(await change)).toEqual(at({ choice: 'private', engine: 'studio', message: 'Now using Studio’s own server' }))
    expect(starts).toEqual([{ FORNAX_STUDIO_ENGINE: 'studio' }])
    expect(sent.at(-1)[1].busy).toBe(false)
  })

  it('answers only Studio\'s own page, and only a choice it knows; changes nothing when it can\'t save', async () => {
    const { d, ipcMain, call, starts, asked } = setUp({ saved: null })
    for (const channel of ['studio:server-choice', 'studio:server-choice-save', 'studio:shared-stop', 'studio:shared-start']) {
      expect(ipcMain.handlers[channel]({}, 'private')).toBeNull()
    }
    expect(call('studio:server-choice-save', 'Private')).toBeNull()
    expect(fs.existsSync(path.join(d, FILE))).toBe(false)
    expect(asked).toEqual([])

    const blocked = path.join(dir(), 'not-a-folder')
    fs.writeFileSync(blocked, '')
    const stuck = setUp({ d: blocked, saved: null })
    expect(plain(await stuck.call('studio:server-choice-save', 'shared')))
      .toEqual(at({ choice: 'private', engine: 'studio', message: 'The desktop app couldn’t save this choice, so nothing changed.' }))
    expect([...starts, ...stuck.starts]).toEqual([])
  })

  it('is never left busy when the windows can\'t be listed (one closing), and the next change still runs', async () => {
    const ipcMain = fakeIpc()
    let broken = true
    const sent = []
    const windows = () => {
      if (broken) throw new Error('Object has been destroyed')
      return [{ webContents: { send: (c, s) => sent.push(s) } }]
    }
    let starts = 0
    serverChoice({ dir: dir(), env: {}, ipcMain, fromStudio, windows, restart: async () => { starts += 1 }, post: async () => new Response('{}') })
    expect(await ipcMain.handlers['studio:server-choice-save'](STUDIO, 'shared')).toMatchObject({ choice: 'shared', busy: false })
    broken = false
    expect(await ipcMain.handlers['studio:server-choice-save'](STUDIO, 'private')).toMatchObject({ choice: 'private', busy: false })
    expect(starts).toBe(2)
    expect(sent.at(-1)).toMatchObject({ choice: 'private', busy: false })
  })

  it('sends on to the windows still open when one closes as it is sent', async () => {
    const ipcMain = fakeIpc()
    const sent = []
    const windows = () => [{ webContents: { send: () => { throw new Error('Object has been destroyed') } } }, { webContents: { send: (c, s) => sent.push(s) } }]
    serverChoice({ dir: dir(), env: {}, ipcMain, fromStudio, windows, restart: async () => {}, post: async () => new Response('{}') })
    await ipcMain.handlers['studio:server-choice-save'](STUDIO, 'shared')
    expect(sent.at(-1)).toMatchObject({ choice: 'shared', busy: false })
  })
})
