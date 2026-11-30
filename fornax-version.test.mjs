import { spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'

const A = 'a'.repeat(40), B = 'b'.repeat(40), C = 'c'.repeat(40)
const tags = [`${A}\trefs/tags/v0.3.2`, `${B}\trefs/tags/v0.4.0`, `${C}\trefs/tags/v0.4.0^{}`, `${C}\trefs/tags/v0.4.0-rc1`].join('\n') + '\n'
const run = (commit, tag = '') => {
  const r = spawnSync('sh', ['scripts/fornax-version.sh', commit], { input: tags, encoding: 'utf8', env: { PATH: process.env.PATH, RELEASE_TAG: tag } })
  return r.status === 0 ? r.stdout.trim() : `refused: ${r.stderr.trim()}`
}

describe('the version of the Fornax at fornax.ref', () => {
  it('is its release tag’s', () => expect(run(A)).toBe('0.3.2'))
  it('is an annotated tag’s, from the commit it is of', () => expect(run(C)).toBe('0.4.0'))
  it('is none at any other commit: a development build', () => expect(run('d'.repeat(40))).toBe(''))
  it('is refused for what isn’t a commit', () => {
    for (const bad of ['', 'main', '.'.repeat(40), A.slice(1)]) expect(run(bad)).toMatch(/^refused: fornax.ref isn't a/)
  })
  it('must be the Studio release’s own', () => {
    expect(run(A, 'v0.3.2')).toBe('0.3.2')
    expect(run(A, 'v0.3.3')).toMatch(/^refused: Studio v0.3.3 is built on Fornax 0.3.2/)
    expect(run('d'.repeat(40), 'v0.3.3')).toMatch(/which is no release/)
  })
})
