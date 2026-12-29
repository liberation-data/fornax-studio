import { describe, expect, it } from 'vitest'
import type { Model, Placement } from './api'
import { HOST_SERVER_OFF, VIDEO_NEEDS_PRIVATE, VIDEO_OFF, heldReason, videoOffOn, idleLine, idleSpan, loadReason, modelActions } from './modelActions'

const SERVER = 'https://fornax.example:8443'
const placement = (p: Partial<Placement> = {}): Placement => ({
  placement: 'server', server: SERVER, provided: true, valid: true, problem: null, local: 'off', features: { load: 'server' }, ...p,
})
const local = (load = 'local' as const) => placement({ placement: 'local', server: null, local: 'on', features: { load } })

describe('modelActions', () => {
  it('loads, unloads and pins on a server that takes them, hosted or not', () => {
    for (const hosted of [false, true]) expect(modelActions(placement(), hosted, SERVER)).toEqual({ load: true, pin: true, note: null })
  })

  it('loads and unloads here, with nothing to pin, as before', () => {
    expect(modelActions(local(), false, null)).toEqual({ load: true, pin: false, note: null })
  })

  it('offers nothing hosted with no server, and says the host\'s server is off: nothing runs on the host\'s computer', () => {
    // What desk-server.cjs's backend answers for a launch line with `fornax: null`: here, with FORNAX_LOCAL=off.
    const hostedHere = placement({ placement: 'local', server: null, provided: false, local: 'off', features: { load: 'local' } })
    expect(modelActions(hostedHere, true, null)).toEqual({ load: false, pin: false, note: HOST_SERVER_OFF })
    expect(HOST_SERVER_OFF).toBe('The host’s Fornax4j server is off, so models can’t be loaded here. Turn it on in the host to load one.')
  })

  it('says nothing of the host\'s server standalone, nor hosted with one', () => {
    expect(modelActions(local(), false, null).note).toBeNull()
    expect(modelActions(placement(), true, SERVER).note).toBeNull()
  })

  it('offers nothing on a server older than its model routes, saying so, nor one that can\'t load from here', () => {
    expect(modelActions(placement({ features: { load: 'off' } }), true, SERVER))
      .toEqual({ load: false, pin: false, note: `${SERVER} manages its own models: it is older than the routes Studio loads them through.` })
    expect(modelActions(placement({ features: { load: 'unsupported' } }), false, SERVER)).toEqual({ load: false, pin: false, note: null })
    expect(modelActions(placement({ features: {} }), false, SERVER).load).toBe(false)
  })

  it('is as it was with no placement (not read yet, or an older backend): here, Load and Unload; hosted or a server\'s list, none', () => {
    for (const p of [undefined, null]) {
      expect(modelActions(p, false, null)).toEqual({ load: true, pin: false, note: null })
      // hosted, nothing says the host's server is off until the placement does
      expect(modelActions(p, true, null)).toEqual({ load: false, pin: false, note: null })
      expect(modelActions(p, false, SERVER).load).toBe(false)
    }
  })
})

describe('loadReason', () => {
  const m = (extra: Partial<Model>) => ({ id: 'x', available: true, ...extra }) as Model
  it('says why a model can\'t be loaded yet, or nothing when it can', () => {
    expect(loadReason(m({}), SERVER)).toBeNull()
    expect(loadReason(m({ available: false, download: { state: 'downloading', progress: null } }), SERVER))
      .toBe(`Still downloading to ${SERVER}: load it once it is there`)
    expect(loadReason(m({ available: false, download: { state: 'downloading', progress: null } }), null))
      .toBe('Still downloading to the server: load it once it is there')
    expect(loadReason(m({ available: false, download: { state: 'failed', code: null, message: null } }), SERVER))
      .toBe('Its download failed: get it again to load it')
    expect(loadReason(m({ available: false }), null)).toBe('Some of its files aren’t here')
  })
})

describe('idleSpan (fornax-studio#140)', () => {
  const onServer = (idleMinutes?: number | null): Placement => ({ placement: 'server', server: 'https://fornax.example:8443', provided: true,
    valid: true, problem: null, local: 'off', features: { load: 'server' }, ...(idleMinutes === undefined ? {} : { idleMinutes }) })

  it('says the server\'s idle timeout in the unit it reads best in', () => {
    expect([15, 1, 1.5, 0.5, 0.001, 60, 120, 90].map(n => idleSpan(onServer(n)))).toEqual([
      '15 idle minutes', '1 idle minute', '1.5 idle minutes', '30 idle seconds', '1 idle second', '1 idle hour', '2 idle hours', '90 idle minutes'])
    // Rounded before the unit is chosen, so a timeout a hair under a minute or an hour isn't "60 idle seconds" or "60 idle minutes".
    expect([0.999, 59.99, 119.999].map(n => idleSpan(onServer(n)))).toEqual(['1 idle minute', '1 idle hour', '2 idle hours'])
    expect(idleLine('15 idle minutes')).toBe('Unpinned, a model unloads after 15 idle minutes; pin one to keep it loaded.')
  })

  it('says nothing for a server that never unloads one, one that doesn\'t say, and models here', () => {
    expect(idleSpan(onServer(null))).toBeNull()
    expect(idleSpan(onServer())).toBeNull()
    expect([0, -5, Number.NaN, Number.POSITIVE_INFINITY].map(n => idleSpan(onServer(n)))).toEqual([null, null, null, null])
    expect(idleSpan({ ...onServer(15), placement: 'local', server: null })).toBeNull()
    expect(idleSpan(null)).toBeNull()
    expect(idleSpan(undefined)).toBeNull()
  })
})

describe('heldReason and held kinds (fornax-studio#359)', () => {
  const shared = (video = 'unsupported' as const) => placement({ server: 'http://127.0.0.1:54154', shared: true, features: { load: 'server', video, image: 'server' } })

  it('holds video back on the shared server, saying to switch to Private', () => {
    expect(heldReason(shared(), 'video')).toBe(VIDEO_NEEDS_PRIVATE)
    expect(VIDEO_NEEDS_PRIVATE).toBe('Video runs on Studio’s own server for now. Switch to Private in Settings to make videos.')
    expect(modelActions(shared(), false, 'http://127.0.0.1:54154')).toEqual({ load: true, pin: true, note: null, held: { video: VIDEO_NEEDS_PRIVATE } })
  })

  it('hosted, says the shared server as any other, with no Private to switch to (fornax-studio#361)', () => {
    const server = 'http://127.0.0.1:54154'
    expect(heldReason(shared('off' as never), 'video', true)).toBe(videoOffOn(server))
    expect(heldReason(shared(), 'video', true)).toBe(`Studio doesn’t run video models on ${server} yet.`)
    expect(modelActions(shared('off' as never), true, server).held).toEqual({ video: videoOffOn(server) })
    expect(modelActions(shared(), true, server).held).toBeUndefined()
  })

  it('holds nothing back where the kind runs: here, a server that runs it, or before the placement answers', () => {
    for (const p of [local(), placement({ shared: true, features: { load: 'server', video: 'server' as never } }), undefined, null]) {
      expect(heldReason(p, 'video')).toBeNull()
      expect(modelActions(p, false, null).held).toBeUndefined()
    }
    // kinds no window here runs, or whose work the placement doesn't name, are never held
    expect(heldReason(shared(), 'chat')).toBeNull()
    expect(heldReason(shared(), 'image')).toBeNull()
  })

  it('on a server that isn\'t the shared one, says Studio doesn\'t run the kind there yet, with no switch to suggest', () => {
    const elsewhere = placement({ features: { load: 'server', video: 'unsupported' } })
    expect(heldReason(elsewhere, 'video')).toBe(`Studio doesn’t run video models on ${SERVER} yet.`)
    expect(heldReason(elsewhere, 'video')).not.toContain('Private')
  })

  it('holds nothing back in Models but video on the shared server: elsewhere the window sends its models there to load for the server\'s other apps', () => {
    const elsewhere = placement({ features: { load: 'server', video: 'unsupported', image: 'unsupported' } })
    expect(modelActions(elsewhere, false, SERVER).held).toBeUndefined()
    const sharedImage = placement({ shared: true, features: { load: 'server', video: 'server', image: 'unsupported' } })
    expect(modelActions(sharedImage, false, SERVER).held).toBeUndefined()
  })
  it('holds video back on a server with it off (no ffmpeg), saying what to do, on the shared server and any other (fornax4j#1206)', () => {
    expect(heldReason(shared('off' as never), 'video')).toBe(VIDEO_OFF)
    expect(VIDEO_OFF).toBe('This server can’t make videos: it has no ffmpeg. Install ffmpeg where the server runs, or switch to Private in Settings.')
    expect(modelActions(shared('off' as never), false, 'http://127.0.0.1:54154')).toEqual({ load: true, pin: true, note: null, held: { video: VIDEO_OFF } })
    // a server the environment or Settings names: no Private to switch to, so the words don't suggest one
    const elsewhere = placement({ features: { load: 'server', video: 'off' } })
    expect(heldReason(elsewhere, 'video')).toBe(`${SERVER} can’t make videos: it has no ffmpeg. Install ffmpeg where the server runs.`)
    expect(modelActions(elsewhere, false, SERVER).held).toEqual({ video: heldReason(elsewhere, 'video') })
  })

  it('keeps every other feature\'s off its own: loads off is the server managing its models, never a kind held back', () => {
    const loadsOff = placement({ features: { load: 'off', video: 'server', image: 'off' as never } })
    expect(modelActions(loadsOff, false, SERVER)).toEqual({ load: false, pin: false, note: `${SERVER} manages its own models: it is older than the routes Studio loads them through.` })
    for (const kind of ['video', 'image', 'song', 'chat'] as const) expect(heldReason(loadsOff, kind)).toBeNull()
    // and video off with no server (never sent) holds nothing back here
    expect(heldReason(local(), 'video')).toBeNull()
  })
})
