import { describe, expect, it } from 'vitest'
import type { Model, Placement } from './api'
import { HOST_SERVER_OFF, loadReason, modelActions } from './modelActions'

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
