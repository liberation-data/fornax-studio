import { describe, expect, it, vi } from 'vitest'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { ALLOWED, permitted, guardPermissions } = require('./permissions.cjs')

const HOME = 'http://localhost:5190'

describe('what Studio\'s window may ask for (#352)', () => {
  it('grants Studio\'s own page the clipboard write and full screen, and nothing else', () => {
    expect([...ALLOWED].sort()).toEqual(['clipboard-sanitized-write', 'fullscreen'])
    for (const from of [`${HOME}/`, `${HOME}/?open=video`, HOME]) {
      expect(permitted('clipboard-sanitized-write', from, HOME)).toBe(true)
      expect(permitted('fullscreen', from, HOME)).toBe(true)
    }
    for (const permission of ['media', 'display-capture', 'notifications', 'geolocation', 'clipboard-read', 'midi', 'midiSysex',
      'pointerLock', 'openExternal', 'mediaKeySystem', 'window-management', 'fileSystem', 'hid', 'serial', 'usb', 'idle-detection',
      'storage-access', 'unknown', '', undefined])
      expect(permitted(permission, `${HOME}/`, HOME)).toBe(false)
  })

  it('refuses any other page, even one on this computer', () => {
    for (const from of ['http://localhost:51900/', 'http://127.0.0.1:5190/', 'https://localhost:5190/', 'https://example.com/',
      'http://localhost:5190.example.com/', 'file:///tmp/x.html', 'data:text/html,x', 'null', '', undefined, null])
      expect(permitted('clipboard-sanitized-write', from, HOME)).toBe(false)
  })

  it('answers the session\'s requests and checks', () => {
    const handlers = {}
    const session = { setPermissionRequestHandler: fn => { handlers.request = fn }, setPermissionCheckHandler: fn => { handlers.check = fn } }
    guardPermissions(session, HOME)
    const answer = (permission, requestingUrl) => { const callback = vi.fn(); handlers.request({}, permission, callback, { requestingUrl }); return callback.mock.calls }
    expect(answer('fullscreen', `${HOME}/`)).toEqual([[true]])
    expect(answer('media', `${HOME}/`)).toEqual([[false]])
    expect(answer('fullscreen', 'https://example.com/')).toEqual([[false]])
    expect(handlers.check({}, 'clipboard-sanitized-write', `${HOME}/`, {})).toBe(true)
    expect(handlers.check({}, 'notifications', `${HOME}/`, {})).toBe(false)
    expect(handlers.check({}, 'clipboard-sanitized-write', 'https://example.com', {})).toBe(false)
  })
})
