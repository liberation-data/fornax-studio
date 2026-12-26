import { describe, expect, it, vi } from 'vitest'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { external, loopback, outside, keepOnPage } = require('./external-links.cjs')

const HOME = 'http://localhost:51800'

/** A webContents with only what keepOnPage uses, keeping the handlers it is given. */
const contents = () => {
  const on = {}
  return { on: (name, fn) => { on[name] = fn }, setWindowOpenHandler: fn => { on.open = fn }, handlers: on }
}

describe('links out of Studio (#69)', () => {
  it('lets only web and mail addresses leave', () => {
    expect(['https://a.b/c', 'http://a.b', 'mailto:x@a.b'].map(external)).toEqual([true, true, true])
    expect(['javascript:alert(1)', 'file:///etc/passwd', 'vscode://x', 'data:text/html,x', '/models', ''].map(external))
      .toEqual([false, false, false, false, false, false])
  })

  it('never sends an address on this computer out (#352)', () => {
    const local = [
      'http://localhost', 'http://localhost:5190/api/models', 'https://LOCALHOST/', 'http://localhost./', 'http://localhost../',
      'http://studio.localhost/', 'http://a.b.localhost.:80/', 'http://local%68ost/',
      'http://127.0.0.1:5191/api/health', 'http://127.1/', 'http://127.255.255.254/', 'http://2130706433/', 'http://0x7f.0.0.1/',
      'http://127.0.0.1./', 'http://0.0.0.0:5190/', 'http://0/',
      'http://[::1]:5190/', 'http://[0:0:0:0:0:0:0:1]/', 'http://[::]/', 'http://[::ffff:127.0.0.1]/', 'http://[::ffff:127.9.8.7]/',
      'http://[::ffff:0.0.0.0]/',
      'http://user:pass@localhost/', 'http://example.com@127.0.0.1/', 'http://example.com:80@[::1]/',
    ]
    expect(local.filter(external)).toEqual([])
    const away = [
      'https://huggingface.co/settings/tokens', 'http://localhost.example.com/', 'http://mylocalhost/', 'http://127.0.0.1.nip.io/',
      'http://localhost5/', 'http://example.localdomain/', 'http://ip6-localhost.example.com/',
      'http://128.0.0.1/', 'http://10.0.0.1/', 'http://1.0.0.127/', 'http://[::2]/', 'http://[::ffff:8.8.8.8]/', 'http://[2001:db8::1]/',
      'http://localhost@example.com/', 'http://127.0.0.1:5190@example.com/', 'mailto:someone@localhost',
    ]
    expect(away.filter(url => !external(url))).toEqual([])
  })

  it('tells a loopback host from the name new URL gives', () => {
    expect(['localhost', 'x.localhost', '127.0.0.1', '0.0.0.0', '[::1]', '[::]', '[::ffff:7f00:1]', '[::ffff:0:0]'].map(loopback))
      .toEqual([true, true, true, true, true, true, true, true])
    expect(['example.com', 'localhostx', '1.2.3.4', '[::ffff:808:808]', '[::ffff:0:1]', ''].map(loopback))
      .toEqual([false, false, false, false, false, false])
  })

  it('opens a new window\'s web address in the system browser, never in Studio, and drops any other', () => {
    const wc = contents(), opened = vi.fn()
    keepOnPage(wc, HOME, outside(opened))
    expect(wc.handlers.open({ url: 'https://example.com' })).toEqual({ action: 'deny' })
    expect(wc.handlers.open({ url: 'javascript:alert(1)' })).toEqual({ action: 'deny' })
    expect(opened.mock.calls).toEqual([['https://example.com']])
  })

  it('keeps the window on Studio\'s page: a navigation away is stopped, and a web one opened outside', () => {
    const wc = contents(), opened = vi.fn()
    keepOnPage(wc, HOME, outside(opened))
    const go = url => { const event = { preventDefault: vi.fn() }; wc.handlers['will-navigate'](event, url); return event.preventDefault.mock.calls.length }
    expect([go(`${HOME}/?open=chat`), go(HOME)]).toEqual([0, 0])
    expect([go('https://example.com'), go('file:///etc/passwd'), go('http://localhost:51800@evil.com/')]).toEqual([1, 1, 1])
    expect(opened.mock.calls).toEqual([['https://example.com'], ['http://localhost:51800@evil.com/']])
  })

  it('stops a navigation to another local server and opens nothing (#352)', () => {
    const wc = contents(), opened = vi.fn()
    keepOnPage(wc, HOME, outside(opened))
    const event = { preventDefault: vi.fn() }
    wc.handlers['will-navigate'](event, 'http://localhost:51900/')
    expect(wc.handlers.open({ url: 'http://127.0.0.1:5191/api/health' })).toEqual({ action: 'deny' })
    expect(wc.handlers.open({ url: 'http://ip6-localhost:5190/' })).toEqual({ action: 'deny' })
    expect(event.preventDefault).toHaveBeenCalled()
    expect(opened).not.toHaveBeenCalled()
  })

  it('opens no web link whose host is dots only, and logs nothing for it (#352)', () => {
    const opened = vi.fn(), logError = vi.fn()
    expect(['http://./', 'http://../x', 'https://.:443/'].filter(external)).toEqual([])
    for (const url of ['http://./', 'http://../x', 'https://.:443/', 'javascript:alert(1)', 'file:///etc/passwd']) outside(opened, { logError })(url)
    expect(opened).not.toHaveBeenCalled()
    expect(logError).not.toHaveBeenCalled()
  })

  it('refuses the names a default hosts file gives this computer, in any case, with a trailing dot or a port (#352)', () => {
    const names = ['localhost.localdomain', 'localhost4', 'localhost4.localdomain4', 'localhost6', 'localhost6.localdomain6',
      'ip6-localhost', 'ip6-loopback']
    expect(names.map(loopback)).toEqual(names.map(() => true))
    const urls = names.flatMap(name => [`http://${name}/`, `https://${name.toUpperCase()}/x`, `http://${name}./`, `http://${name}:5191/api`])
    expect(urls.filter(external)).toEqual([])
  })

  it('opens look-alikes of those names (#352)', () => {
    const opened = vi.fn()
    const urls = ['http://localhost5/', 'http://example.localdomain/', 'http://ip6-localhost.example.com/', 'http://localhost4.example/',
      'http://my-ip6-loopback/', 'http://localhost6.localdomain/']
    for (const url of urls) outside(opened)(url)
    expect(opened.mock.calls.flat()).toEqual(urls)
  })

  it('logs a link to this computer it doesn\'t open, its origin and path only (#352)', () => {
    const opened = vi.fn(), logError = vi.fn()
    outside(opened, { logError })('http://me:hunter2@LOCALHOST.LOCALDOMAIN:5191/api/models?key=s3cret#t0ken')
    outside(opened, { logError })('http://[::1]/')
    expect(opened).not.toHaveBeenCalled()
    expect(logError.mock.calls).toEqual([
      ['[Electron] Not opened: http://localhost.localdomain:5191/api/models is an address on this computer'],
      ['[Electron] Not opened: http://[::1]/ is an address on this computer'],
    ])
    expect(String(logError.mock.calls)).not.toMatch(/me:|hunter2|s3cret|t0ken/)
  })

  it('logs a link the system won\'t open, whether its open rejects or throws (#352)', async () => {
    const logError = vi.fn(), refused = vi.fn(async () => { throw new Error('no handler') })
    outside(refused, { logError })('https://example.com/')
    await vi.waitFor(() => expect(logError).toHaveBeenCalledWith('[Electron] Could not open a link:', new Error('no handler')))
    const thrown = vi.fn(() => { throw new Error('thrown') })
    expect(() => outside(thrown, { logError })('https://example.com/')).not.toThrow()
    await vi.waitFor(() => expect(logError).toHaveBeenCalledWith('[Electron] Could not open a link:', new Error('thrown')))
  })
})
