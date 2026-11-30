import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const A = 'a'.repeat(40), B = 'b'.repeat(40), C = 'c'.repeat(40), E = 'e'.repeat(40)
const tags = [`${A}\trefs/tags/v0.3.2`, `${B}\trefs/tags/v0.4.0`, `${C}\trefs/tags/v0.4.0^{}`, `${C}\trefs/tags/v0.4.0-rc1`, `${E}\trefs/tags/v0.10.0`, `${E}\trefs/tags/v0.9.0`].join('\n') + '\n'
const run = (commit, tag = '') => {
  const r = spawnSync('sh', ['scripts/fornax-version.sh', commit], { input: tags, encoding: 'utf8', env: { PATH: process.env.PATH, RELEASE_TAG: tag } })
  return r.status === 0 ? r.stdout.trim() : `refused: ${r.stderr.trim()}`
}

describe('the version of the Fornax at fornax.ref', () => {
  it('is its release tag’s', () => expect(run(A)).toBe('0.3.2'))
  it('is an annotated tag’s, from the commit it is of', () => expect(run(C)).toBe('0.4.0'))
  it('is the highest of several', () => expect(run(E)).toBe('0.10.0'))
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

// build-server.sh on a Fornax whose gradlew only says what it was asked for.
describe('the version build-server.sh builds Fornax as', () => {
  const asked = env => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'build-server-'))
    try {
      const fornax = path.join(tmp, 'fornax')
      for (const dir of ['fornax-studio-server/build/libs', 'fornax-cli/build/install/fornax-cli/bin', 'fornax-cli/build/install/fornax-cli/lib']) mkdirSync(path.join(fornax, dir), { recursive: true })
      for (const f of ['fornax-studio-server/build/libs/fornax-studio-server.jar', ...['fornax', 'fornax.cmd'].map(f => `fornax-cli/build/install/fornax-cli/bin/${f}`)]) writeFileSync(path.join(fornax, f), '')
      writeFileSync(path.join(fornax, 'gradlew'), `#!/bin/sh\necho "$@" >> '${tmp}/asked'\n`, { mode: 0o755 })
      cpSync('scripts/build-server.sh', path.join(tmp, 'studio/scripts/build-server.sh'))
      const r = spawnSync('bash', [path.join(tmp, 'studio/scripts/build-server.sh')], { encoding: 'utf8', env: { PATH: process.env.PATH, FORNAX_HOME: fornax, ...env } })
      expect(r.status, r.stderr).toBe(0)
      return readFileSync(path.join(tmp, 'asked'), 'utf8').trim().split('\n')
    } finally { rmSync(tmp, { recursive: true, force: true }) }
  }
  const jar = ':fornax-studio-server:studioJar', cli = ':fornax-cli:installDist'
  it('is the release’s, of the backend and of the fornax command', () =>
    expect(asked({ FORNAX_VERSION: '0.3.2' })).toEqual([`-q -Pversion=0.3.2 ${jar}`, `-q -Pversion=0.3.2 ${cli}`]))
  it('is its own, of no release', () => {
    for (const env of [{}, { FORNAX_VERSION: '' }]) expect(asked(env)).toEqual([`-q ${jar}`, `-q ${cli}`])
  })
})
