import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const require = createRequire(import.meta.url)
const { createLog, logWindow, redactor, lineSplitter, levelOf, parseLine, readPage, MAX_LINE, REDACTED } = require('./log.cjs')

const TOKEN = 'hf_AbCdEfGhIjKlMnOpQrStUv'
const SECRET = '0123456789abcdef0123456789abcdef'
let dir, file
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'log-'))
  file = path.join(dir, 'a.log')
})
afterEach(() => {
  vi.useRealTimers()
  fs.rmSync(dir, { recursive: true })
})
const log = (extra = {}) => createLog({ file, redact: redactor([SECRET]).redact, ...extra })

describe('redactor', () => {
  it('takes out the tokens it is told of, and those that look like one', () => {
    const { add, redact } = redactor([SECRET, undefined, null, '', 'abc'])
    add('my+odd/token=1')
    for (const text of [`x ${SECRET} y`, TOKEN, `Authorization: Bearer ${'q'.repeat(20)}`, 'HF_TOKEN=whatever123', 'x-fornax-studio-secret: zzzzzzzz', '{"token":"plainvalue"}',
      'http://h/x?token=plainvalue', 'my+odd/token=1', `a=${encodeURIComponent('my+odd/token=1')}`]) {
      const out = redact(text)
      expect(out, text).toContain(REDACTED)
      expect(out).not.toMatch(/0123456789abcdef|AbCdEf|qqqq|whatever|zzzz|plainvalue|odd/)
    }
  })
  it('leaves the rest, the engines\' own tokens above all', () => {
    const { redact } = redactor(['abc'])
    for (const text of ['eos token = 151645', 'token: 42', '12.5 tokens per second', 'abc', 'hf_hub']) expect(redact(text)).toBe(text)
  })
})

describe('the log', () => {
  it('keeps no token: not in the file, in memory, live, or in the terminal, even with a colour in the middle of it', async () => {
    const echoed = []
    const l = log({ echo: e => echoed.push(e.text), liveEveryMs: 1 })
    const live = []
    l.follow(b => live.push(...b.lines))
    l.add('info', 'studio', `secret ${SECRET}`)
    l.add('info', 'backend', `t hf_AbCdEf\u001b[0mGhIjKlMnOpQr \u0007`)
    const s = l.stream('backend')
    s.write(Buffer.from(`split ${TOKEN.slice(0, 9)}`))
    s.write(Buffer.from(`${TOKEN.slice(9)}\n`))
    await new Promise(r => setTimeout(r, 30))
    const everywhere = JSON.stringify([echoed, live, l.follow(() => {}).lines, fs.readFileSync(file, 'utf8')])
    expect(live.length).toBe(3)
    expect(everywhere).not.toMatch(/0123456789abcdef|AbCdEf|GhIjKl|\\u001b/)
    expect(everywhere).toContain(REDACTED)
  })

  it('is written in the form it is read in', () => {
    const l = log({ now: () => new Date('2026-11-29T01:02:03.004Z') })
    l.add('info', 'studio', 'App ready')
    l.add('error', 'backend', 'boom failed')
    l.add('warn', 'server', 'warning: w')
    l.flush()
    expect(fs.readFileSync(file, 'utf8')).toBe('[2026-11-29T01:02:03.004Z] [Electron] App ready\n[2026-11-29T01:02:03.004Z] ERROR: [fornax] boom failed\n[2026-11-29T01:02:03.004Z] WARN: [Next.js] warning: w\n')
    expect(l.page(null).entries.map(e => [e.level, e.source, e.text])).toEqual([['info', 'studio', 'App ready'], ['error', 'backend', 'boom failed'], ['warn', 'server', 'warning: w']])
    l.add('info', 'studio', 'one\ntwo')
    l.flush()
    expect(fs.readFileSync(file, 'utf8').split('\n').length).toBe(5)
  })

  it('is written on its own, and can be read by no one else', async () => {
    const l = log()
    l.add('info', 'studio', 'x')
    await new Promise(setImmediate)
    expect(fs.readFileSync(file, 'utf8')).toContain('x')
    expect(fs.statSync(file).mode & 0o077).toBe(0)
  })

  it('is the user\'s alone, new or not', () => {
    fs.writeFileSync(file, '')
    fs.chmodSync(file, 0o644)
    log().close()
    expect(fs.statSync(file).mode & 0o077).toBe(0)
  })

  it('holds a bounded number of lines and characters', () => {
    const l = log({ maxLines: 100, maxChars: 1e9 })
    for (let i = 0; i < 5000; i++) l.add('info', 'backend', `line ${i}`)
    const { lines } = l.follow(() => {})
    expect(lines.length).toBeLessThanOrEqual(110)
    expect(lines.at(-1).text).toBe('line 4999')
    const c = log({ maxLines: 1e6, maxChars: 10000 })
    for (let i = 0; i < 500; i++) c.add('info', 'backend', 'x'.repeat(1000))
    expect(c.follow(() => {}).lines.length).toBeLessThanOrEqual(11)
  })

  it('sends live lines in batches, and leaves the oldest of a flood out, saying how many', () => {
    vi.useFakeTimers()
    const l = log({ maxLines: 100, liveEveryMs: 200 })
    const batches = []
    l.follow(b => batches.push(b))
    for (let i = 0; i < 10; i++) l.add('info', 'backend', `a${i}`)
    vi.advanceTimersByTime(199)
    expect(batches.length).toBe(0)
    vi.advanceTimersByTime(1)
    expect(batches.map(b => [b.lines.length, b.dropped])).toEqual([[10, 0]])
    for (let i = 0; i < 5000; i++) l.add('info', 'backend', `b${i}`)
    vi.advanceTimersByTime(200)
    expect(batches[1].lines.length).toBeLessThanOrEqual(100)
    expect(batches[1].lines.length + batches[1].dropped).toBe(5000)
    expect(batches[1].lines.at(-1).text).toBe('b4999')
    expect(Object.keys(batches[1].lines[0]).sort()).toEqual(['at', 'level', 'n', 'source', 'text', 'time'])
  })

  it('sends nothing once the window has gone', () => {
    vi.useFakeTimers()
    const l = log()
    const heard = vi.fn()
    l.follow(heard)
    l.add('info', 'studio', 'a')
    l.unfollow()
    l.add('info', 'studio', 'b')
    vi.advanceTimersByTime(1000)
    expect(heard).not.toHaveBeenCalled()
  })

  it('gives each line once: in memory, or in the file before it', () => {
    fs.writeFileSync(file, '[2026-11-28T00:00:00.000Z] [Electron] an earlier run é\n')
    const l = log({ maxLines: 100 })
    for (let i = 0; i < 1000; i++) l.add('info', 'backend', `line é ${i}`)
    const { lines, older } = l.follow(() => {})
    const page = l.page(older)
    expect(page.start).toBe(0)
    const all = [...page.entries, ...lines].map(e => e.text)
    expect(all).toEqual(['an earlier run é', ...Array.from({ length: 1000 }, (_, i) => `line é ${i}`)])
  })

  it('says where in the file each line starts, in memory, live or read back, so earlier lines go on from any of them', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })  // a batch due before the file's next write
    const l = log({ liveEveryMs: 200 })
    for (let i = 0; i < 3; i++) l.add('info', 'backend', `é ${i}`)
    const { lines } = l.follow(b => lines.push(...b.lines))
    l.add('info', 'backend', 'é 3')
    vi.advanceTimersByTime(200)
    const read = l.page(null).entries
    expect(read.map(e => e.at)).toEqual(lines.map(e => e.at))
    for (let i = 0; i < 4; i++) expect(l.page(lines[i].at).entries.map(e => e.text)).toEqual(['é 0', 'é 1', 'é 2', 'é 3'].slice(0, i))
  })

  it('goes on in memory when there is no file to write', () => {
    const l = createLog({ file: path.join(dir, 'no', 'such'), redact: t => t })
    l.add('info', 'studio', 'x')
    expect(l.follow(() => {})).toMatchObject({ lines: [{ text: 'x' }], older: null })
    expect(l.page(null)).toEqual({ entries: [], start: 0 })
  })

  it('gives a stack the level of the error it is under', () => {
    const l = log()
    l.stream('backend').write(Buffer.from('java.lang.IllegalStateException: x\n\tat a.b(C.java:1)\nnext\n'))
    expect(l.follow(() => {}).lines.map(e => [e.level, e.source])).toEqual([['error', 'backend'], ['error', 'backend'], ['info', 'backend']])
  })

  it('cuts a line too long to show', () => {
    const l = log()
    l.add('info', 'backend', 'x'.repeat(50000))
    expect(l.follow(() => {}).lines[0].text.length).toBeLessThan(MAX_LINE + 20)
  })

  it('takes out what would draw as anything but the text', () => {
    const l = log()
    l.add('info', 'backend', '\u001b[31mred\u001b[0m a‮b\u0000c⁦d\ttab <b>x</b>')
    expect(l.follow(() => {}).lines[0].text).toBe('red abcd\ttab <b>x</b>')
  })
})

describe('readPage', () => {
  const write = n => fs.writeFileSync(file, Array.from({ length: n }, (_, i) => `[2026-11-29T00:00:00.000Z] [fornax] line ${i} ${TOKEN}\n`).join(''))

  it('reads a long file from its end, a page at a time, back to its start', () => {
    write(3000)
    const { redact } = redactor()
    const seen = []
    let before = null
    do {
      const page = readPage(file, before, redact, 4096)
      expect(page.entries.length).toBeGreaterThan(0)
      expect(page.entries.length).toBeLessThan(100)
      seen.unshift(...page.entries)
      before = page.start
    } while (before > 0)
    expect(seen.map(e => e.text)).toEqual(Array.from({ length: 3000 }, (_, i) => `line ${i} ${REDACTED}`))
  })

  it('reads only its page of a file too long to read', () => {
    write(20000)
    const read = vi.spyOn(fs, 'readSync')
    readPage(file, null, t => t, 4096)
    expect(read.mock.calls.reduce((sum, c) => sum + c[3], 0)).toBe(4096)
    read.mockRestore()
  })

  it('gets past a line longer than a page, showing no half of it', () => {
    fs.writeFileSync(file, `first\n${'y'.repeat(10000)}${TOKEN}\nlast\n`)
    const seen = []
    let before = null
    for (let i = 0; i < 20 && before !== 0; i++) {
      const page = readPage(file, before, t => t, 4096)
      seen.unshift(...page.entries.map(e => e.text))
      before = page.start
    }
    expect(before).toBe(0)
    expect(seen).toContain('last')
    expect(seen).toContain('first')
    expect(JSON.stringify(seen)).not.toContain('AbCdEf')
  })

  it('shows no half of a line longer than a page, wherever its pages end, and all of the lines around it', () => {
    const form = '[2026-11-29T00:00:00.000Z] [fornax] '
    fs.writeFileSync(file, `${form}first\n${form}${'y'.repeat(1000)}\n${form}last\n`)
    for (let bytes = 60; bytes < 1300; bytes++) {
      const seen = []
      let before = null
      for (let i = 0; i < 50 && before !== 0; i++) {
        const page = readPage(file, before, t => t, bytes)
        seen.unshift(...page.entries.map(e => e.text))
        before = page.start
      }
      expect(before).toBe(0)
      expect(seen.filter(text => text !== 'y'.repeat(1000)), `${bytes}`).toEqual(['first', 'last'])
    }
  })

  it('has no earlier lines in a file cut short since, rather than the newest again', () => {
    const l = createLog({ file, redact: t => t })
    l.add('info', 'backend', 'x'.repeat(500))
    l.add('info', 'backend', 'y')
    const at = l.follow(() => {}).lines[1].at
    fs.truncateSync(file, 0)
    l.add('info', 'backend', 'z')
    l.flush()
    expect(l.page(at)).toEqual({ entries: [], start: 0 })
    l.close()
  })

  it('has no lines for a file that is gone, or an offset outside it', () => {
    expect(readPage(path.join(dir, 'none'), null, t => t)).toEqual({ entries: [], start: 0 })
    write(2)
    expect(readPage(file, 1e9, t => t)).toEqual({ entries: [], start: 0 })
    expect(readPage(file, 0, t => t)).toEqual({ entries: [], start: 0 })
  })
})

describe('parseLine', () => {
  it('reads the log\'s form, and earlier ones', () => {
    expect(parseLine('[2026-11-29T00:00:00.000Z] ERROR: [Next.js Error] x failed')).toEqual({ time: '2026-11-29T00:00:00.000Z', level: 'error', source: 'server', text: 'x failed' })
    // All of stderr was ERROR once, and llama.cpp's ordinary lines are on it.
    expect(parseLine('[2026-11-29T00:00:00.000Z] ERROR: [fornax] llama_model_loader: loaded meta data')).toMatchObject({ level: 'info', source: 'backend' })
    expect(parseLine('[2026-11-29T00:00:00.000Z] ==== Starting ====')).toMatchObject({ level: 'info', source: 'studio', text: '==== Starting ====' })
    expect(parseLine('[2026-11-29T00:00:00.000Z] [fornax] a\u2028b')).toMatchObject({ source: 'backend', text: 'a\u2028b' })
    expect(parseLine('  at x', { time: 't', level: 'error', source: 'backend' })).toEqual({ time: 't', level: 'error', source: 'backend', text: '  at x' })
  })
})

describe('levelOf', () => {
  it('is what the line says, and a stack goes with what it is under', () => {
    for (const t of ['ERROR x', 'java.lang.IllegalStateException: no', 'failed to load', 'Exception in thread "main"', 'TypeError: x']) expect(levelOf(t), t).toBe('error')
    expect(levelOf('warning: x')).toBe('warn')
    for (const t of ['loaded', 'terror', 'llm_load: vocab']) expect(levelOf(t), t).toBe('info')
    expect(levelOf('\tat a.b(C.java:1)', 'error')).toBe('error')
    expect(levelOf('next line', 'error')).toBe('info')
  })
})

describe('lineSplitter', () => {
  const split = (...chunks) => {
    const lines = []
    const s = lineSplitter(l => lines.push(l))
    chunks.forEach(c => s.write(Buffer.isBuffer(c) ? c : Buffer.from(c)))
    s.end()
    return lines
  }
  it('gives whole lines, however they are cut up, and the last one', () => {
    expect(split('a\nb', 'c\r', '\nd\n\n', '50%\r51%\re')).toEqual(['a', 'bc', 'd', '50%', '51%', 'e'])
    const e = Buffer.from('é\n')
    expect(split(e.subarray(0, 1), e.subarray(1))).toEqual(['é'])
  })
  it('holds no more than a bound of a line that does not end, and goes on after it', () => {
    const lines = split(...Array.from({ length: 50 }, () => 'x'.repeat(10000)), '\nnext\n')
    expect(lines.map(l => l.length)).toEqual([65536, 4])
  })
})

describe('logWindow', () => {
  const start = () => {
    const handlers = new Map()
    const ipcMain = Object.assign(new EventEmitter(), { handle: (c, f) => handlers.set(c, f) })
    const l = log({ liveEveryMs: 1 })
    const page = Object.assign(new EventEmitter(), { sent: [], send: (...a) => page.sent.push(a), isDestroyed: () => false })
    const state = { state: 'failed', reason: 'no Java' }
    const openPath = vi.fn(async () => '')
    const view = logWindow({ ipcMain, fromStudio: e => e.ours, log: l, backend: () => state, openPath })
    view.watch(page)
    const ask = (channel, ours = true, ...args) => handlers.get(channel)({ ours, sender: page }, ...args)
    return { ipcMain, l, page, ask, openPath, view }
  }
  const soon = () => new Promise(r => setTimeout(r, 20))

  it('tells the studio\'s page the lines, how the backend is, and what is added', async () => {
    const { l, page, ask, view } = start()
    l.add('info', 'studio', 'before')
    expect(ask('studio:logs')).toMatchObject({ lines: [{ text: 'before' }], backend: { state: 'failed', reason: 'no Java' } })
    l.add('info', 'studio', 'after')
    await soon()
    expect(page.sent[0]).toMatchObject(['studio:logs-lines', { lines: [{ text: 'after' }], dropped: 0 }])
    view.backendChanged()
    expect(page.sent[1]).toEqual(['studio:logs-backend', { state: 'failed', reason: 'no Java' }])
  })

  it('tells any other page nothing', async () => {
    const { l, page, ask, openPath } = start()
    l.add('info', 'studio', 'x')
    for (const c of ['studio:logs', 'studio:logs-open']) expect(ask(c, false)).toBeNull()
    expect(ask('studio:logs-older', false, 10)).toBeNull()
    l.add('info', 'studio', 'y')
    await soon()
    expect(page.sent).toEqual([])
    expect(openPath).not.toHaveBeenCalled()
  })

  it('reads and opens no file but the log', () => {
    const { l, ask, openPath } = start()
    l.add('info', 'studio', 'x')
    for (const bad of ['/etc/passwd', -1, 1.5, NaN, null, {}, undefined]) expect(ask('studio:logs-older', true, bad)).toBeNull()
    expect(ask('studio:logs-older', true, 1e6).entries).toMatchObject([])
    ask('studio:logs-open', true, '/etc/passwd')
    expect(openPath.mock.calls).toEqual([[file]])
    expect(fs.readFileSync(file, 'utf8')).toContain('x')
  })

  it.each([
    ['stops', (page, ipcMain) => ipcMain.emit('studio:logs-stop', { sender: page })],
    ['reloads', page => page.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })],
    ['crashes', page => page.emit('render-process-gone')],
    ['closes', page => page.emit('destroyed')],
  ])('sends nothing more once the page %s', async (_, go) => {
    const { ipcMain, l, page, ask, view } = start()
    const unfollow = vi.spyOn(l, 'unfollow')
    ask('studio:logs')
    go(page, ipcMain)
    expect(unfollow).toHaveBeenCalledOnce()
    l.add('info', 'studio', 'x')
    await soon()
    view.backendChanged()
    expect(page.sent).toEqual([])
  })
})
