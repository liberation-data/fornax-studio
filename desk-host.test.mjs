import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// The hosting marker: what a Desk host packing Studio must provide, and what it may leave out. The host refuses a path
// that isn't a plain relative one inside the resources folder, or that is in app/.
const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
const { deskHost } = pkg
const plain = p => typeof p === 'string' && p !== '' && !p.startsWith('/') && !p.includes('\\') && !/^[A-Za-z]:/.test(p)
  && p.split('/').every(segment => !['', '.', '..'].includes(segment)) && !p.startsWith('app')

describe('the deskHost marker', () => {
  it('speaks protocol 1', () => expect(deskHost.protocol).toBe(1))

  it('lets the host leave out the natives and the fornax command, and nothing else', () => {
    expect(deskHost.unhosted).toEqual(['server/native', 'server/fornax-cli'])
  })

  it('asks for a Java of at least 25, with a sorted list of the JDK’s own modules', () => {
    const { feature, modules } = deskHost.hostJava
    expect(feature).toBe(25)
    expect(modules.length).toBeGreaterThan(0)
    for (const module of modules) expect(module).toMatch(/^(java|jdk)\.[a-z][a-z0-9]*(\.[a-z][a-z0-9]*)*$/)
    expect(modules).toEqual([...new Set(modules)].sort())
  })

  it('names the Java it may leave out where build-jre.sh writes it, which the packaging copies to resources', () => {
    expect(deskHost.hostJava.jre).toBe('server/jre')
    expect(readFileSync('scripts/build-jre.sh', 'utf8')).toContain('out="$here/server/jre"')
    const server = pkg.build.extraResources.find(r => r.from === 'server')
    expect(server).toMatchObject({ to: 'server', filter: expect.arrayContaining(['jre/**/*']) })
  })

  it('lets the host leave out only what the packaging copies to resources', () => {
    const { filter } = pkg.build.extraResources.find(r => r.from === 'server' && r.to === 'server')
    for (const p of deskHost.unhosted) expect(filter, p).toContain(`${p.replace(/^server\//, '')}/**/*`)
  })

  it('gives only plain relative paths inside the resources folder, none in app', () => {
    for (const p of [...deskHost.unhosted, deskHost.hostJava.jre]) expect(plain(p), p).toBe(true)
    for (const p of ['', '/server/jre', 'server\\jre', 'server/../jre', './server', 'server//jre', 'server/jre/', 'app', 'app/server', 'C:/jre'])
      expect(plain(p), p).toBe(false)
  })
})
