import { describe, expect, it } from 'vitest'
import type { CachedFile, ModelFilesListing, PartialFile } from './api'
import { bytes } from './format'
import { deleteAsk, deleteTarget, fileRows, fileSizeWords, freedWords, rowActions, statusWords } from './modelFiles'

const MB = 2 ** 20
const file = (f: Partial<CachedFile> = {}): CachedFile => ({ repo: 'o/m', file: 'm-Q4_K_M.gguf', size: 300 * MB, state: 'ready', reason: null, ...f })
const partial = (p: Partial<PartialFile> = {}): PartialFile => ({
  repo: 'o/m', file: 'm-Q8_0.gguf', etag: 'abc', bytesSoFar: 100 * MB, size: 400 * MB, downloading: false, resume: 'o/m:m-Q8_0.gguf', ...p,
})
const listing = (l: Partial<ModelFilesListing> = {}): ModelFilesListing => ({ onServer: false, files: [], partials: [], ...l })

describe('the files view rows', () => {
  it('lists files and partials together, by repo (case aside) and then path', () => {
    const rows = fileRows(listing({
      files: [file({ repo: 'z/last', file: 'a.gguf' }), file({ repo: 'A/first', file: 'b.gguf' }), file({ repo: 'A/first', file: 'a.gguf' })],
      partials: [partial({ repo: 'm/mid', file: 'p.gguf' })],
    }))
    expect(rows.map(r => `${r.repo}/${r.file}`)).toEqual(['A/first/a.gguf', 'A/first/b.gguf', 'm/mid/p.gguf', 'z/last/a.gguf'])
    expect(new Set(rows.map(r => r.key)).size).toBe(rows.length)
  })

  it('lists nothing with a server, or from a backend older than the view', () => {
    expect(fileRows(listing({ onServer: true, files: [file()] }))).toEqual([])
    expect(fileRows(null)).toEqual([])
  })

  it('says ready plainly and the rest in brackets, with an unreadable file\'s reason', () => {
    const [unreadable, ready] = fileRows(listing({ files: [file({ file: 'b.gguf' }), file({ file: 'a.gguf', state: 'unreadable', reason: 'its GGUF header can\'t be read: cut short' })] }))
    expect(statusWords(ready!)).toBe('ready')
    expect(ready!.reason).toBeNull()
    expect(statusWords(unreadable!)).toBe('[unreadable]')
    expect(unreadable!.reason).toContain('cut short')
    const [stopped] = fileRows(listing({ partials: [partial()] }))
    expect(statusWords(stopped!)).toBe('[partial]')
    const [under] = fileRows(listing({ partials: [partial({ downloading: true })] }))
    expect(statusWords(under!)).toBe('[downloading]')
  })

  it('says a partial\'s size as what has arrived of the whole', () => {
    const [p] = fileRows(listing({ partials: [partial()] }))
    expect(fileSizeWords(p!)).toBe(`${bytes(100 * MB)} of ${bytes(400 * MB)}`)
    const [unknown] = fileRows(listing({ partials: [partial({ size: -1 })] }))
    expect(fileSizeWords(unknown!)).not.toContain('of')
    const [f] = fileRows(listing({ files: [file()] }))
    expect(fileSizeWords(f!)).toBe(bytes(300 * MB))
  })

  it('offers Resume for a stopped download only, and Delete for anything not downloading now', () => {
    const [stopped] = fileRows(listing({ partials: [partial()] }))
    const [under] = fileRows(listing({ partials: [partial({ downloading: true })] }))
    const [ready] = fileRows(listing({ files: [file()] }))
    const [bad] = fileRows(listing({ files: [file({ state: 'unreadable', reason: 'x' })] }))
    expect(rowActions(stopped!)).toEqual({ resume: true, delete: true })
    expect(rowActions(under!)).toEqual({ resume: false, delete: false })
    expect(rowActions(ready!)).toEqual({ resume: false, delete: true })
    expect(rowActions(bad!)).toEqual({ resume: false, delete: true })
  })

  it('deletes a partial by its etag and a file by its path', () => {
    const [p] = fileRows(listing({ partials: [partial()] }))
    const [f] = fileRows(listing({ files: [file()] }))
    expect(deleteTarget(p!)).toEqual({ repo: 'o/m', etag: 'abc' })
    expect(deleteTarget(f!)).toEqual({ repo: 'o/m', file: 'm-Q4_K_M.gguf' })
  })

  it('asks before a delete, naming the file, and keeping it is the other answer', () => {
    const [f] = fileRows(listing({ files: [file({ file: 'sub/m-Q4_K_M.gguf' })] }))
    const ask = deleteAsk(f!)
    expect(ask.title).toBe('Delete m-Q4_K_M.gguf?')
    expect(ask.message).toContain('sub/m-Q4_K_M.gguf from o/m')
    expect(ask.message).toContain('downloaded again')
    expect([ask.confirmLabel, ask.cancelLabel]).toEqual(['Delete', 'Keep'])
    const [p] = fileRows(listing({ partials: [partial()] }))
    expect(deleteAsk(p!).message).toContain('starts from the beginning')
    const [bad] = fileRows(listing({ files: [file({ state: 'unreadable', reason: 'x' })] }))
    expect(deleteAsk(bad!).message).toContain('no model loads from it')
  })

  it('says what a delete freed, or that another file still uses the data', () => {
    const [f] = fileRows(listing({ files: [file()] }))
    expect(freedWords(f!, 300 * MB)).toBe(`Deleted m-Q4_K_M.gguf, freeing ${bytes(300 * MB)}.`)
    expect(freedWords(f!, 0)).toBe('Deleted m-Q4_K_M.gguf. Its data stays: another file uses it.')
  })
})
