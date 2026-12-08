import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

/** Studio's own components and style sheets (not their tests), with comments taken out. */
const sources = (ext: RegExp) => readdirSync(import.meta.dirname)
  .filter(f => ext.test(f) && !f.includes('.test.'))
  .map(f => ({ file: f, text: readFileSync(path.join(import.meta.dirname, f), 'utf8').replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '') }))
const found = (ext: RegExp, pattern: RegExp) => sources(ext).filter(s => pattern.test(s.text)).map(s => s.file)

describe('section headers (fornax-studio#162)', () => {
  it('carry no action: Desk draws one at the far end of the title\'s row, apart from what it acts on', () => {
    expect(found(/\.tsx$/, /<Section\b[^>]*\bactions=/)).toEqual([])
  })
})

describe('focus on opening a window (fornax-studio#162)', () => {
  it('is never taken by a control: nothing autofocuses', () => {
    expect(found(/\.tsx$/, /\bautoFocus\b/)).toEqual([])
  })

  it('shows its ring only for the keyboard: no style draws one on a bare :focus', () => {
    expect(found(/\.css$/, /:focus(?![-\w])/)).toEqual([])
  })
})

describe('the catalogue\'s words (fornax-studio#162)', () => {
  it('name Fornax4j, not Fornax', () => {
    expect(found(/\.tsx?$/, /Fornax knows|Fornax(\\)?'s catalogue/)).toEqual([])
  })
})
