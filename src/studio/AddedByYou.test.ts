import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { AddedByYou, addedState } from './AddedByYou'
import type { AddedModel } from './addedModels'
import type { PullFailure, Status } from './api'
import { addedFailure, addedFailuresOf } from './downloads'
import { listedFailure } from './modelList'
import { SERVER_ACCESS } from './ServerAccess'

const SERVER = 'https://fornax.example:8443'
const REF = 'acme/thing-GGUF:Q4_K_M'
const added = { ref: REF, license: null, licenseLink: null, cardUrl: 'https://huggingface.co/acme/thing-GGUF', files: ['thing-Q4_K_M.gguf'], server: SERVER } as unknown as AddedModel
const disk = { id: REF, reason: 'DISK_SPACE', message: `The server (${SERVER}): no room for ${REF}` } as PullFailure
/** The status a server gives, listing the reference's download as failed there. */
const failedThere = {
  models: [{ id: `chat:${REF}`, available: false, download: { state: 'failed', code: 'insufficient_disk', message: `no room for ${REF}`, failure: disk } }],
} as unknown as Status
const draw = (failures: Record<string, PullFailure>, pulling = new Set<string>(), progress: Record<string, never> = {}) => renderToStaticMarkup(createElement(AddedByYou, {
  models: [added], progress, failures, downloaded: () => false, pulling, onGet: () => {}, onCancel: () => {}, onRemove: () => {},
}))

describe('Added by you, with a server', () => {
  it('shows a reference\'s download that failed there, whoever started it, in the server\'s words', () => {
    const f = addedFailure(undefined, listedFailure(failedThere)(REF), false, false)
    const html = draw(f ? { [REF]: f } : {})
    expect(html).toContain('Failed')
    expect(html).toContain(`no room for ${REF}`)
  })

  it('says Downloading… instead while this page starts a pull of it', () => {
    const f = addedFailure(undefined, listedFailure(failedThere)(REF), true, false)
    expect(f).toBeNull()
    const html = draw({}, new Set([REF]))
    expect(html).toContain('Downloading…')
    expect(html).not.toContain('Failed')
  })
})

describe('Added by you, while it downloads', () => {
  it('fills Cancel in the danger colour (#262)', () => {
    const html = draw({}, new Set(), { [REF]: { bytes: 1, total: 2 } } as never)
    expect(html).toMatch(/<button[^>]*data-intent="destructive"[^>]*>Cancel<\/button>/)
  })
})

describe('listedFailure', () => {
  it('is the failure a server lists for a reference, case aside, as its error event', () => {
    expect(listedFailure(failedThere)(REF)).toBe(disk)
    expect(listedFailure(failedThere)(REF.toLowerCase())).toBe(disk)
    expect(listedFailure(failedThere)('acme/other-GGUF:Q4_K_M')).toBeNull()
    expect(listedFailure(null)(REF)).toBeNull()
  })
  it('is found under the kind the lookup said, and under chat, which a server lists a download by until it reads the file (fornax-studio#139)', () => {
    const under = (kind: string) => ({ models: [{ ...failedThere.models[0], id: `${kind}:${REF}` }] }) as unknown as Status
    expect(listedFailure(under('embedding'))(REF, 'embedding')).toBe(disk)
    expect(listedFailure(under('chat'))(REF, 'embedding')).toBe(disk)
    expect(listedFailure(under('embedding'))(REF, null)).toBeNull()
    expect(addedFailuresOf([{ ...added, kind: 'embedding' }], {
      failures: {}, failedOnServer: listedFailure(under('embedding')), ended: new Set(), pulling: new Set(), downloaded: () => false,
    })).toEqual({ [REF]: disk })
  })
  it('is none when a copy is ready or downloading: the failure was of a download before it', () => {
    const also = (extra: object) => ({ models: [...failedThere.models, { id: `chat:${REF.toLowerCase()}`, ...extra }] }) as unknown as Status
    expect(listedFailure(also({ available: true, download: null }))(REF)).toBeNull()
    expect(listedFailure(also({ available: false, download: { state: 'downloading', progress: null } }))(REF)).toBeNull()
  })
  it('without the backend\'s failure, says the listing\'s words as the server\'s, and a refusal there as the server\'s access', () => {
    const bare = (code: string) => ({ server: SERVER, models: [{ id: `chat:${REF}`, available: false, download: { state: 'failed', code, message: 'the Hub said 403' } }] }) as unknown as Status
    expect(listedFailure(bare('hub_access_denied'))(REF)).toEqual({ id: REF, reason: SERVER_ACCESS, message: `The server (${SERVER}): the Hub said 403` })
    expect(listedFailure(bare('insufficient_disk'))(REF)).toMatchObject({ reason: 'SERVER', message: `The server (${SERVER}): the Hub said 403` })
    const html = draw({ [REF]: listedFailure(bare('hub_access_denied'))(REF) as PullFailure })
    expect(html).not.toContain('the Hub said 403')
  })
})

describe('addedFailure', () => {
  const own = { id: REF, reason: 'NOT_FOUND', message: 'this page saw it fail' }
  it('is this page\'s own failure first, else the server\'s unless this page pulls it, and none once downloaded', () => {
    expect(addedFailure(own, disk, false, false)).toBe(own)
    expect(addedFailure(undefined, disk, false, false)).toBe(disk)
    expect(addedFailure(undefined, disk, true, false)).toBeNull()
    expect(addedFailure(own, disk, true, false)).toBe(own)
    expect(addedFailure(own, disk, false, true)).toBeNull()
  })
})

describe('addedState', () => {
  it('is Downloading… while pulled with no progress yet, not once downloaded', () => {
    expect(addedState(added, undefined, undefined, false, true)).toEqual({ color: 'amber', words: 'Downloading…' })
    expect(addedState(added, undefined, undefined, true, true).words).toBe('On the server')
    expect(addedState(added, undefined, disk, false, false)).toEqual({ color: 'red', words: 'Failed' })
  })
})

describe('addedFailuresOf', () => {
  const on = (extra: Partial<Parameters<typeof addedFailuresOf>[1]> = {}) => ({
    failures: {}, failedOnServer: listedFailure(failedThere), ended: new Set<string>(), pulling: new Set<string>(), downloaded: () => false, ...extra,
  })
  it('says the server\'s listed failure of each added reference', () => {
    expect(addedFailuresOf([added], on())).toEqual({ [REF]: disk })
  })
  it('doesn\'t while this page pulls it, nor once its pull here has ended until the status is read again', () => {
    expect(addedFailuresOf([added], on({ pulling: new Set([REF]) }))).toEqual({})
    expect(addedFailuresOf([added], on({ ended: new Set([REF]) }))).toEqual({})
  })
  it('nor once it is downloaded, while this page\'s own failure comes first', () => {
    expect(addedFailuresOf([added], on({ downloaded: () => true }))).toEqual({})
    const own = { id: REF, reason: 'IO', message: 'lost' }
    expect(addedFailuresOf([added], on({ failures: { [REF]: own }, ended: new Set([REF]) }))).toEqual({ [REF]: own })
  })
})
