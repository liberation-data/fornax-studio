import { describe, expect, it, vi } from 'vitest'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { external, loopback, openOutside, outside, keepOnPage } = require('./external-links.cjs')

const HOME = 'http://localhost:51800'

/** A dns.promises.lookup over `names` (name to address or addresses), failing as getaddrinfo does for any other name. */
const resolver = names => vi.fn(async name => {
  if (!(name in names)) throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${name}`), { code: 'ENOTFOUND' })
  return [names[name]].flat().map(address => ({ address, family: address.includes(':') ? 6 : 4 }))
})
const WEB = { 'example.com': '93.184.215.14', 'evil.com': '203.0.113.9' }

/** Lets the lookups a handler started finish. */
const settle = () => new Promise(resolve => setImmediate(resolve))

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

  it('opens nothing whose name resolves to this computer: the hosts file\'s names, the user\'s own, DNS ones (#352)', async () => {
    const lookup = resolver({
      'localhost.localdomain': '127.0.0.1', localhost4: '127.0.0.1', 'localhost6.localdomain6': '::1', 'ip6-localhost': '::1',
      'ip6-loopback': '::1', 'my-dev-box': '127.0.1.1', '127.0.0.1.nip.io': '127.0.0.1', 'mapped.example': '::ffff:127.0.0.1',
      'any.example': '0.0.0.0', 'both.example': ['93.184.215.14', '127.0.0.1'], ...WEB,
    })
    const opened = vi.fn()
    const urls = ['http://localhost.localdomain/', 'http://LOCALHOST4:5191/', 'http://localhost6.localdomain6./', 'http://ip6-localhost/',
      'http://ip6-loopback/', 'http://my-dev-box:5190/api/models', 'http://127.0.0.1.nip.io/', 'https://mapped.example/',
      'http://any.example/', 'http://both.example/']
    expect(await Promise.all(urls.map(url => openOutside(url, opened, lookup)))).toEqual(urls.map(() => false))
    expect(opened).not.toHaveBeenCalled()
    expect(lookup.mock.calls.map(([name]) => name)).toContain('localhost6.localdomain6')
  })

  it('opens a web name that resolves elsewhere or not at all, and looks up no address or mail (#352)', async () => {
    const lookup = resolver(WEB), opened = vi.fn()
    const urls = ['https://example.com/a', 'http://not-found.invalid/', 'http://10.0.0.1/', 'http://[2001:db8::1]/', 'mailto:x@my-dev-box']
    expect(await Promise.all(urls.map(url => openOutside(url, opened, lookup)))).toEqual(urls.map(() => true))
    expect(opened.mock.calls.flat().sort()).toEqual([...urls].sort())
    expect(lookup.mock.calls).toEqual([['example.com', { all: true }], ['not-found.invalid', { all: true }]])
    expect(await openOutside('javascript:alert(1)', opened, lookup)).toBe(false)
    expect(await openOutside('http://localhost:5190/', opened, lookup)).toBe(false)
    expect(lookup).toHaveBeenCalledTimes(2)
  })

  it('opens a new window\'s web address in the system browser, never in Studio, and drops any other', async () => {
    const wc = contents(), opened = vi.fn()
    keepOnPage(wc, HOME, outside(opened, { lookup: resolver(WEB) }))
    expect(wc.handlers.open({ url: 'https://example.com' })).toEqual({ action: 'deny' })
    expect(wc.handlers.open({ url: 'javascript:alert(1)' })).toEqual({ action: 'deny' })
    await settle()
    expect(opened.mock.calls).toEqual([['https://example.com']])
  })

  it('keeps the window on Studio\'s page: a navigation away is stopped, and a web one opened outside', async () => {
    const wc = contents(), opened = vi.fn()
    keepOnPage(wc, HOME, outside(opened, { lookup: resolver(WEB) }))
    const go = url => { const event = { preventDefault: vi.fn() }; wc.handlers['will-navigate'](event, url); return event.preventDefault.mock.calls.length }
    expect([go(`${HOME}/?open=chat`), go(HOME)]).toEqual([0, 0])
    expect([go('https://example.com'), go('file:///etc/passwd'), go('http://localhost:51800@evil.com/')]).toEqual([1, 1, 1])
    await settle()
    expect(opened.mock.calls).toEqual([['https://example.com'], ['http://localhost:51800@evil.com/']])
  })

  it('stops a navigation to another local server and opens nothing (#352)', async () => {
    const wc = contents(), opened = vi.fn()
    keepOnPage(wc, HOME, outside(opened, { lookup: resolver({ 'my-dev-box': '127.0.1.1' }) }))
    const event = { preventDefault: vi.fn() }
    wc.handlers['will-navigate'](event, 'http://localhost:51900/')
    expect(wc.handlers.open({ url: 'http://127.0.0.1:5191/api/health' })).toEqual({ action: 'deny' })
    expect(wc.handlers.open({ url: 'http://my-dev-box:5190/' })).toEqual({ action: 'deny' })
    await settle()
    expect(event.preventDefault).toHaveBeenCalled()
    expect(opened).not.toHaveBeenCalled()
  })

  it('reads a loopback answer with a zone id as one (#352)', async () => {
    const lookup = resolver({ 'zoned.example': '::1%lo', 'link.example': 'fe80::1%eth0' }), opened = vi.fn()
    expect(await openOutside('http://zoned.example/', opened, lookup)).toBe(false)
    expect(await openOutside('http://link.example/', opened, lookup)).toBe(true)
    expect(opened.mock.calls).toEqual([['http://link.example/']])
  })

  it('opens nothing when a lookup has no answer in time, and says so (#352)', async () => {
    const hang = vi.fn(() => new Promise(() => {})), opened = vi.fn(), logError = vi.fn()
    await expect(openOutside('https://slow.example/', opened, hang, 10)).rejects.toThrow('No answer for slow.example in 10 ms')
    outside(opened, { lookup: hang, wait: 10, logError })('https://slow.example/x')
    await vi.waitFor(() => expect(logError).toHaveBeenCalled())
    expect(String(logError.mock.calls[0][1])).toContain('https://slow.example/x not opened')
    expect(opened).not.toHaveBeenCalled()
  })

  it('logs a link with no answer without its user and password (#352)', async () => {
    const hang = vi.fn(() => new Promise(() => {})), logError = vi.fn()
    outside(vi.fn(), { lookup: hang, wait: 10, logError })('https://me:hunter2@slow.example:8443/x?q=1')
    await vi.waitFor(() => expect(logError).toHaveBeenCalled())
    const said = String(logError.mock.calls[0][1])
    expect(said).toContain('https://slow.example:8443/x?q=1 not opened')
    expect(said).not.toMatch(/me|hunter2/)
  })

  it('clears its timer on an answer, and ignores one that comes after it (#352)', async () => {
    vi.useFakeTimers()
    try {
      const opened = vi.fn()
      expect(await openOutside('https://example.com/', opened, resolver(WEB))).toBe(true)
      expect(vi.getTimerCount()).toBe(0)
      let fail
      const late = vi.fn(() => new Promise((_, reject) => { fail = reject }))
      const open = openOutside('https://late.example/', opened, late, 10)
      const refused = expect(open).rejects.toThrow('No answer for late.example')
      await vi.advanceTimersByTimeAsync(10)
      await refused
      fail(new Error('getaddrinfo ENOTFOUND late.example')) // Handled by the race: no unhandled rejection.
      await vi.advanceTimersByTimeAsync(0)
      expect(vi.getTimerCount()).toBe(0)
      expect(opened.mock.calls).toEqual([['https://example.com/']])
    } finally {
      vi.useRealTimers()
    }
  })

  it('opens a name the resolver says doesn\'t exist, and nothing on any other lookup failure, saying why (#352)', async () => {
    const failing = code => vi.fn(async name => {
      throw Object.assign(new Error(`getaddrinfo ${code} ${name}`), code === undefined ? {} : { code })
    })
    const opened = vi.fn()
    for (const code of ['ENOTFOUND', 'EAI_NONAME', 'EAI_NODATA'])
      expect(await openOutside(`https://${code.toLowerCase()}.example/`, opened, failing(code))).toBe(true)
    expect(opened).toHaveBeenCalledTimes(3)
    opened.mockClear()
    await expect(openOutside('https://again.example/', opened, failing('EAI_AGAIN'))).rejects.toThrow('Lookup of again.example failed (EAI_AGAIN)')
    await expect(openOutside('https://fail.example/', opened, failing('ESERVFAIL'))).rejects.toThrow('(ESERVFAIL)')
    await expect(openOutside('https://odd.example/', opened, failing('EWHATEVER'))).rejects.toThrow('(EWHATEVER)')
    await expect(openOutside('https://bare.example/', opened, failing(undefined))).rejects.toThrow('(no code)')
    await expect(openOutside('https://thrown.example/', opened, vi.fn(async () => { throw 'not an error' }))).rejects.toThrow('(no code)')
    // As Node's lookup refuses an argument it won't take, such as ''.
    const invalid = vi.fn(async () => {
      throw Object.assign(new TypeError("The argument 'hostname' is invalid"), { code: 'ERR_INVALID_ARG_VALUE' })
    })
    await expect(openOutside('https://invalid.example/', opened, invalid)).rejects.toThrow('(ERR_INVALID_ARG_VALUE)')
    expect(opened).not.toHaveBeenCalled()
  })

  it('logs a failed lookup without the link\'s user and password, or the error\'s own words (#352)', async () => {
    const logError = vi.fn(), opened = vi.fn()
    const lookup = vi.fn(async () => { throw Object.assign(new Error('getaddrinfo EAI_AGAIN me:hunter2'), { code: 'EAI_AGAIN' }) })
    outside(opened, { lookup, logError })('https://me:hunter2@flaky.example/x')
    await vi.waitFor(() => expect(logError).toHaveBeenCalled())
    const said = String(logError.mock.calls[0][1])
    expect(said).toContain('Lookup of flaky.example failed (EAI_AGAIN); https://flaky.example/x not opened')
    expect(said).not.toMatch(/me|hunter2/)
    expect(opened).not.toHaveBeenCalled()
  })

  it('opens no web link whose host is dots only, and looks nothing up for it (#352)', async () => {
    const lookup = vi.fn(), opened = vi.fn()
    for (const url of ['http://./', 'http://../x', 'https://.:443/']) expect(await openOutside(url, opened, lookup)).toBe(false)
    expect(lookup).not.toHaveBeenCalled()
    expect(opened).not.toHaveBeenCalled()
  })

  it('logs a link the system won\'t open (#352)', async () => {
    const logError = vi.fn(), refused = vi.fn(async () => { throw new Error('no handler') })
    outside(refused, { lookup: resolver(WEB), logError })('https://example.com/')
    await vi.waitFor(() => expect(logError).toHaveBeenCalledWith('[Electron] Could not open a link:', new Error('no handler')))
  })
})
