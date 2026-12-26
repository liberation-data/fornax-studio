import { describe, expect, it, vi } from 'vitest'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { external, loopback, keepOnPage } = require('./external-links.cjs')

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
      'http://localhost.localdomain/', 'http://LOCALHOST4:5191/', 'http://localhost6.localdomain6./', 'http://ip6-localhost/',
      'http://ip6-loopback/',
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
    keepOnPage(wc, HOME, opened)
    expect(wc.handlers.open({ url: 'https://example.com' })).toEqual({ action: 'deny' })
    expect(wc.handlers.open({ url: 'javascript:alert(1)' })).toEqual({ action: 'deny' })
    expect(opened.mock.calls).toEqual([['https://example.com']])
  })

  it('keeps the window on Studio\'s page: a navigation away is stopped, and a web one opened outside', () => {
    const wc = contents(), opened = vi.fn()
    keepOnPage(wc, HOME, opened)
    const go = url => { const event = { preventDefault: vi.fn() }; wc.handlers['will-navigate'](event, url); return event.preventDefault.mock.calls.length }
    expect([go(`${HOME}/?open=chat`), go(HOME)]).toEqual([0, 0])
    expect([go('https://example.com'), go('file:///etc/passwd'), go('http://localhost:51800@evil.com/')]).toEqual([1, 1, 1])
    expect(opened.mock.calls).toEqual([['https://example.com'], ['http://localhost:51800@evil.com/']])
  })

  it('stops a navigation to another local server and opens nothing (#352)', () => {
    const wc = contents(), opened = vi.fn()
    keepOnPage(wc, HOME, opened)
    const event = { preventDefault: vi.fn() }
    wc.handlers['will-navigate'](event, 'http://localhost:51900/')
    expect(wc.handlers.open({ url: 'http://127.0.0.1:5191/api/health' })).toEqual({ action: 'deny' })
    expect(event.preventDefault).toHaveBeenCalled()
    expect(opened).not.toHaveBeenCalled()
  })
})
