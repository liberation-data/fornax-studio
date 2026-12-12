import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

// scripts/build-jre.sh in a copy of the studio, with a JDK whose jdeps prints $FOUND and whose jlink says what it was asked
// for and makes a java that only answers -version.
const modules = JSON.parse(readFileSync('package.json', 'utf8')).deskHost.hostJava.modules
const run = (found, env = {}) => {
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'build-jre-'))
  try {
    const studio = path.join(tmp, 'studio'), jdk = path.join(tmp, 'jdk')
    mkdirSync(path.join(studio, 'server'), { recursive: true })
    mkdirSync(path.join(jdk, 'bin'), { recursive: true })
    cpSync('scripts/build-jre.sh', path.join(studio, 'scripts/build-jre.sh'))
    cpSync('package.json', path.join(studio, 'package.json'))
    writeFileSync(path.join(studio, 'server/fornax-studio-server.jar'), '')
    mkdirSync(path.join(studio, 'server/fornax-cli/lib'), { recursive: true })
    writeFileSync(path.join(studio, 'server/fornax-cli/lib/fornax-cli.jar'), '')
    writeFileSync(path.join(jdk, 'bin/jdeps'), `#!/bin/sh\necho "$@" > '${tmp}/scanned'\necho "$FOUND"\n`, { mode: 0o755 })
    writeFileSync(path.join(jdk, 'bin/jlink'), `#!/bin/sh
echo "$@" > '${tmp}/asked'
while [ "$1" != --output ]; do shift; done
mkdir -p "$2/bin"; printf '#!/bin/sh\\necho java 25\\n' > "$2/bin/java"; chmod +x "$2/bin/java"
`, { mode: 0o755 })
    const r = spawnSync('bash', [path.join(studio, 'scripts/build-jre.sh')], { encoding: 'utf8', env: { PATH: process.env.PATH, JAVA_HOME: jdk, FOUND: found, ...env } })
    let asked = null
    try { asked = readFileSync(path.join(tmp, 'asked'), 'utf8').trim() } catch { /* jlink never ran */ }
    let scanned = null
    try { scanned = readFileSync(path.join(tmp, 'scanned'), 'utf8').trim().replaceAll(`${studio}/`, '') } catch { /* jdeps never ran */ }
    return { ok: r.status === 0, out: r.stdout + r.stderr, asked, scanned }
  } finally { rmSync(tmp, { recursive: true, force: true }) }
}

describe('scripts/build-jre.sh', () => {
  it('links package.json’s modules when jdeps finds the same, in any order', () => {
    for (const found of [modules.join(','), [...modules].reverse().join(',')]) {
      const r = run(found)
      expect(r.ok, r.out).toBe(true)
      expect(r.asked).toMatch(new RegExp(`^--add-modules ${modules.join(',').replaceAll('.', '\\.')} `))
      // the server's jar and the fornax command's, as server/jre runs both
      expect(r.scanned).toMatch(/ server\/fornax-studio-server\.jar server\/fornax-cli\/lib\/fornax-cli\.jar$/)
    }
  })
  it('reads the list past jdeps’ split-package warnings', () => {
    const warn = 'Warning: split package: org.tukaani.xz file:///x/server/fornax-cli/lib/xz-1.12.jar server/fornax-studio-server.jar'
    const r = run(`${warn}\n${warn.replace('xz ', 'xz.check ')}\n${modules.join(',')}`)
    expect(r.ok, r.out).toBe(true)
    expect(r.asked).toMatch(new RegExp(`^--add-modules ${modules.join(',').replaceAll('.', '\\.')} `))
  })
  it('fails, and lists nothing, when jdeps prints only warnings', () => {
    const r = run('Warning: split package: org.tukaani.xz a.jar b.jar')
    expect(r.ok).toBe(false)
    expect(r.asked).toBeNull()
    expect(r.out).toContain('jdeps finds:  \n')
  })
  it('fails, links nothing, and prints both lists when jdeps finds others', () => {
    for (const found of [[...modules, 'java.sql'].join(','), modules.slice(1).join(','), '']) {
      const r = run(found)
      expect(r.ok, found).toBe(false)
      expect(r.asked).toBeNull()
      expect(r.out).toContain(`jdeps finds:  ${found.split(',').filter(Boolean).sort().join(',')}`)
      expect(r.out).toContain(`package.json: ${modules.join(',')}`)
      expect(r.out).toContain('Update deskHost.hostJava.modules in package.json')
    }
  })
  it('links FORNAX_STUDIO_JRE_MODULES instead, unchecked', () => {
    const r = run('java.base', { FORNAX_STUDIO_JRE_MODULES: 'java.base,java.sql' })
    expect(r.ok, r.out).toBe(true)
    expect(r.asked).toMatch(/^--add-modules java\.base,java\.sql /)
  })
})
