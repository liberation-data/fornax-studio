import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const k = require('./fornax-command.cjs')
const here = path.dirname(fileURLToPath(import.meta.url))
const helper = path.join(here, 'build', 'linux', 'fornax-launcher.sh')
const realTemplate = path.join(here, 'server', 'fornax-cli', 'bin', 'fornax')

// The shape of fornax-cli's bin/fornax: the three placeholders in single quotes, each one treated as unset when left.
const TEMPLATE = `#!/bin/sh
# a launcher
FORNAX_DEFAULT_JAVA='@FORNAX_JAVA@'
FORNAX_DEFAULT_CLI_LIB='@FORNAX_CLI_LIB@'
FORNAX_DEFAULT_LIBRARY_PATH='@FORNAX_LIBRARY_PATH@'
unrendered() { case "$1" in @*@) return 0 ;; *) return 1 ;; esac; }
unrendered "$FORNAX_DEFAULT_JAVA" && FORNAX_DEFAULT_JAVA=
unrendered "$FORNAX_DEFAULT_CLI_LIB" && FORNAX_DEFAULT_CLI_LIB=
unrendered "$FORNAX_DEFAULT_LIBRARY_PATH" && FORNAX_DEFAULT_LIBRARY_PATH=
printf '%s\\n' "java=$FORNAX_DEFAULT_JAVA" "lib=$FORNAX_DEFAULT_CLI_LIB" "natives=$FORNAX_DEFAULT_LIBRARY_PATH"
`

let tmp
beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fornax-command-')) })
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }))

/** An app's resources folder as the packages lay it out, at dir: server/fornax-cli, and its jre and natives. */
function resources(dir, { template = TEMPLATE, jre = true, natives = true } = {}) {
  fs.mkdirSync(path.join(dir, 'server', 'fornax-cli', 'bin'), { recursive: true })
  fs.mkdirSync(path.join(dir, 'server', 'fornax-cli', 'lib'))
  fs.writeFileSync(path.join(dir, 'server', 'fornax-cli', 'bin', 'fornax'), template)
  if (jre) {
    fs.mkdirSync(path.join(dir, 'server', 'jre', 'bin'), { recursive: true })
    fs.writeFileSync(path.join(dir, 'server', 'jre', 'bin', 'java'), '#!/bin/sh\n', { mode: 0o755 })
  }
  if (natives) fs.mkdirSync(path.join(dir, 'server', 'native'))
  return dir
}

describe('renderLauncher', () => {
  it('fills in each placeholder with a quoted absolute path, and marks the file as Fornax Studio\'s after the #! line', () => {
    const out = k.renderLauncher(TEMPLATE, { java: '/opt/Fornax Studio/jre/bin/java', lib: '/opt/Fornax Studio/lib', natives: '/opt/Fornax Studio/native' })
    const lines = out.split('\n')
    expect(lines[0]).toBe('#!/bin/sh')
    expect(lines[1]).toBe(k.MARKER)
    expect(out).toContain("FORNAX_DEFAULT_JAVA='/opt/Fornax Studio/jre/bin/java'")
    expect(out).toContain("FORNAX_DEFAULT_CLI_LIB='/opt/Fornax Studio/lib'")
    expect(out).toContain("FORNAX_DEFAULT_LIBRARY_PATH='/opt/Fornax Studio/native'")
    expect(out).not.toMatch(/@FORNAX_/)
    expect(k.isStudioLauncher(out)).toBe(true)
  })

  it('leaves a placeholder with no path, for the launcher\'s default', () => {
    const out = k.renderLauncher(TEMPLATE, { lib: '/lib' })
    expect(out).toContain("FORNAX_DEFAULT_JAVA='@FORNAX_JAVA@'")
    expect(out).toContain("FORNAX_DEFAULT_LIBRARY_PATH='@FORNAX_LIBRARY_PATH@'")
  })

  it('gives sh back the paths exactly, spaces, quotes and $ included', () => {
    const java = "/Users/o'brien/Fornax Studio $HOME/java"
    const file = path.join(tmp, 'fornax')
    fs.writeFileSync(file, k.renderLauncher(TEMPLATE, { java, lib: '/a & b', natives: undefined }))
    expect(execFileSync('sh', [file], { encoding: 'utf8' }).split('\n')).toEqual([`java=${java}`, 'lib=/a & b', 'natives=', ''])
  })

  it('refuses a launcher without the placeholders, and a path that isn\'t absolute', () => {
    expect(() => k.renderLauncher(TEMPLATE.replace("'@FORNAX_CLI_LIB@'", "''"), { lib: '/lib' })).toThrow(/@FORNAX_CLI_LIB@/)
    expect(() => k.renderLauncher(TEMPLATE, { lib: 'lib' })).toThrow(/absolute/)
    expect(() => k.renderLauncher(TEMPLATE.replace('#!/bin/sh\n', ''), {})).toThrow(/#!/)
  })
})

describe('launcherState, writeLauncher and removeLauncher', () => {
  it('replaces and removes only Fornax Studio\'s own launcher', () => {
    const file = path.join(tmp, 'bin', 'fornax')
    expect(k.launcherState(file)).toBe('absent')
    k.writeLauncher(file, k.renderLauncher(TEMPLATE, {}))
    expect(k.launcherState(file)).toBe('studio')
    expect(fs.statSync(file).mode & 0o777).toBe(0o755)
    expect(fs.readdirSync(path.dirname(file))).toEqual(['fornax'])
    expect(k.removeLauncher(file)).toBe(true)
    expect(fs.existsSync(file)).toBe(false)

    fs.writeFileSync(file, '#!/bin/sh\nexec java -jar someone-elses.jar\n')
    expect(k.launcherState(file)).toBe('other')
    expect(k.removeLauncher(file)).toBe(false)
    expect(fs.existsSync(file)).toBe(true)
  })

  it('counts a symlink as someone else\'s, even to a launcher of Fornax Studio\'s', () => {
    const studio = path.join(tmp, 'studio-fornax')
    k.writeLauncher(studio, k.renderLauncher(TEMPLATE, {}))
    fs.symlinkSync(studio, path.join(tmp, 'fornax'))
    expect(k.launcherState(path.join(tmp, 'fornax'))).toBe('other')
    expect(k.removeLauncher(path.join(tmp, 'fornax'))).toBe(false)
  })
})

describe('bundledCli', () => {
  it('finds the fornax command the app ships, with its own java and natives', () => {
    const res = resources(path.join(tmp, 'res'))
    const cli = k.bundledCli({ roots: [path.join(tmp, 'none'), res] })
    expect(cli).toEqual({
      root: res,
      template: path.join(res, 'server/fornax-cli/bin/fornax'),
      lib: path.join(res, 'server/fornax-cli/lib'),
      java: path.join(res, 'server/jre/bin/java'),
      natives: path.join(res, 'server/native'),
    })
  })

  it('leaves java and natives to the launcher when the app has none, and is null without fornax-cli', () => {
    const res = resources(path.join(tmp, 'res'), { jre: false, natives: false })
    expect(k.bundledCli({ roots: [res] })).toMatchObject({ java: undefined, natives: undefined })
    expect(k.bundledCli({ roots: [path.join(tmp, 'none')] })).toBeNull()
  })
})

describe('where fornax goes', () => {
  it('is ~/.local/bin on Linux, /usr/local/bin then ~/.local/bin on macOS, and nowhere yet on Windows', () => {
    expect(k.installTargets({ platform: 'linux', home: '/home/u' })).toEqual([{ dir: '/home/u/.local/bin', admin: false }])
    expect(k.installTargets({ platform: 'darwin', home: '/Users/u' })).toEqual([
      { dir: '/usr/local/bin', admin: true }, { dir: '/Users/u/.local/bin', admin: false },
    ])
    expect(k.installTargets({ platform: 'win32', home: 'C:\\Users\\u' })).toEqual([])
  })

  it('refuses a disk image, a translocated app and an AppImage, which all go away', () => {
    expect(k.locationProblem({ platform: 'darwin', resourcesPath: '/Volumes/Fornax Studio/Fornax Studio.app/Contents/Resources' })).toMatch(/disk image/)
    expect(k.locationProblem({ platform: 'darwin', resourcesPath: '/private/var/folders/x/AppTranslocation/ABC/d/Fornax Studio.app/Contents/Resources' })).toMatch(/temporary copy/)
    expect(k.locationProblem({ platform: 'darwin', resourcesPath: '/Applications/Fornax Studio.app/Contents/Resources' })).toBeNull()
    expect(k.locationProblem({ platform: 'linux', resourcesPath: '/opt/Fornax Studio/resources', env: {} })).toBeNull()
    expect(k.locationProblem({ platform: 'linux', resourcesPath: '/tmp/.mount_FornaxAb/resources', env: {} })).toMatch(/AppImage/)
  })

  it('knows whether a folder is on PATH', () => {
    expect(k.onPath('/home/u/.local/bin', '/usr/bin:/home/u/.local/bin/:/bin')).toBe(true)
    expect(k.onPath('/home/u/.local/bin', '/usr/bin:/bin')).toBe(false)
    expect(k.onPath('/home/u/.local/bin', '')).toBe(false)
  })

  it('finds the login shell\'s PATH, and gives up on an rc file that hangs', async () => {
    const env = { HOME: tmp, PATH: '/usr/bin:/bin' }
    fs.writeFileSync(path.join(tmp, '.bash_profile'), 'PATH="/from/profile:$PATH"\n')
    expect(await k.terminalPath({ shell: 'bash', env })).toMatch(/^\/from\/profile:/)
    expect(await k.terminalPath({ shell: path.join(tmp, 'no-such-shell'), env })).toBe('/usr/bin:/bin')
    // An interactive bash ignores SIGTERM, and the sleep it starts keeps its output open.
    fs.writeFileSync(path.join(tmp, '.bash_profile'), 'sleep 3 & while :; do sleep 1; done\n')
    const started = Date.now()
    expect(await k.terminalPath({ shell: 'bash', env, timeout: 500 })).toBe('/usr/bin:/bin')
    expect(Date.now() - started).toBeLessThan(3000)
  })

  it('installs as an administrator over a symlink without writing through it, into a folder that isn\'t there yet', () => {
    const dir = path.join(tmp, "usr local's", 'bin')
    const file = path.join(dir, 'fornax')
    const src = path.join(tmp, 'launcher')
    fs.writeFileSync(src, 'ours\n')
    execFileSync('sh', ['-c', k.adminInstallCommand({ tmp: src, dir, file })])
    expect(fs.readFileSync(file, 'utf8')).toBe('ours\n')
    expect(fs.statSync(file).mode & 0o777).toBe(0o755)

    const theirs = path.join(tmp, 'theirs')
    fs.writeFileSync(theirs, 'theirs\n')
    fs.rmSync(file)
    fs.symlinkSync(theirs, file)
    execFileSync('sh', ['-c', k.adminInstallCommand({ tmp: src, dir, file })])
    expect(fs.lstatSync(file).isSymbolicLink()).toBe(false)
    expect(fs.readFileSync(file, 'utf8')).toBe('ours\n')
    expect(fs.readFileSync(theirs, 'utf8')).toBe('theirs\n')
    expect(fs.readdirSync(dir)).toEqual(['fornax'])
  })

  it('quotes the command for AppleScript', () => {
    expect(k.adminScript(`cp '/tmp/a "b"\\c' /usr/local/bin/fornax`))
      .toBe(`do shell script "cp '/tmp/a \\"b\\"\\\\c' /usr/local/bin/fornax" with administrator privileges`)
  })
})

describe('build/linux/fornax-launcher.sh (the .deb and .rpm\'s /usr/bin/fornax)', () => {
  const run = (res, out) => execFileSync('sh', [helper, res, out], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

  it('writes the same launcher the menu item does', () => {
    const res = resources(path.join(tmp, "Fornax Studio's & co|x"))
    const out = path.join(tmp, 'fornax')
    run(res, out)
    expect(fs.readFileSync(out, 'utf8')).toBe(k.renderLauncher(TEMPLATE, k.bundledCli({ roots: [res] })))
    expect(fs.statSync(out).mode & 0o777).toBe(0o755)
    run(res, out)  // again, over its own
    expect(k.launcherState(out)).toBe('studio')
  })

  it('leaves the placeholders for an app without its own java or natives', () => {
    const res = resources(path.join(tmp, 'res'), { jre: false, natives: false })
    run(res, path.join(tmp, 'fornax'))
    expect(fs.readFileSync(path.join(tmp, 'fornax'), 'utf8')).toBe(k.renderLauncher(TEMPLATE, k.bundledCli({ roots: [res] })))
  })

  it('leaves someone else\'s fornax, and does nothing without fornax-cli', () => {
    const res = resources(path.join(tmp, 'res'))
    const out = path.join(tmp, 'fornax')
    fs.writeFileSync(out, '#!/bin/sh\necho theirs\n')
    run(res, out)
    expect(fs.readFileSync(out, 'utf8')).toBe('#!/bin/sh\necho theirs\n')
    run(path.join(tmp, 'none'), path.join(tmp, 'fornax2'))
    expect(fs.existsSync(path.join(tmp, 'fornax2'))).toBe(false)
  })

  it('carries the same marker as fornax-command.cjs', () => {
    expect(fs.readFileSync(helper, 'utf8')).toContain(`marker="${k.MARKER}"`)
  })
})

describe('refreshLauncher (macOS: a fornax command left behind when the app moved)', () => {
  const ours = k.renderLauncher(TEMPLATE, { lib: '/Applications/Fornax Studio.app/Contents/Resources/server/fornax-cli/lib' })
  const moved = k.renderLauncher(TEMPLATE, { lib: '/Users/u/Applications/Fornax Studio.app/Contents/Resources/server/fornax-cli/lib' })

  it('does nothing where there is none, or it isn\'t Fornax Studio\'s', () => {
    const file = path.join(tmp, 'fornax')
    expect(k.refreshLauncher(file, ours)).toBe('absent')
    expect(fs.existsSync(file)).toBe(false)
    fs.writeFileSync(file, '#!/bin/sh\necho theirs\n')
    expect(k.refreshLauncher(file, ours)).toBe('other')
    expect(fs.readFileSync(file, 'utf8')).toBe('#!/bin/sh\necho theirs\n')
  })

  it('leaves one that is current as it is', () => {
    const file = path.join(tmp, 'fornax')
    k.writeLauncher(file, ours)
    const before = fs.statSync(file).ino
    expect(k.refreshLauncher(file, ours)).toBe('current')
    expect(fs.statSync(file).ino).toBe(before)
  })

  it('rewrites one that is out of date where it may, and only says so where it may not', () => {
    const dir = path.join(tmp, 'bin')
    const file = path.join(dir, 'fornax')
    k.writeLauncher(file, ours)
    expect(k.refreshLauncher(file, moved)).toBe('rewritten')
    expect(fs.readFileSync(file, 'utf8')).toBe(moved)
    expect(fs.statSync(file).mode & 0o777).toBe(0o755)
    fs.chmodSync(dir, 0o555)
    try {
      expect(k.refreshLauncher(file, ours)).toBe('stale')
      expect(fs.readFileSync(file, 'utf8')).toBe(moved)
      expect(fs.readdirSync(dir)).toEqual(['fornax'])
    } finally { fs.chmodSync(dir, 0o755) }
  })
})

// The machine's install record (fornax4j#1457), which the .deb and .rpm write beside /usr/bin/fornax.
describe('build/linux/fornax-launcher.sh\'s install record', () => {
  const run = (res, out, ...rest) => execFileSync('sh', [helper, res, out, ...rest], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  const withJar = (dir, version = '0.4.14') => {
    const res = resources(dir)
    fs.writeFileSync(path.join(res, 'server', 'fornax-cli', 'lib', `fornax-cli-${version}.jar`), '')
    fs.writeFileSync(path.join(res, 'server', 'fornax-cli', 'lib', `fornax-api-${version}.jar`), '')
    return res
  }
  const recordAt = () => path.join(tmp, 'share', 'fornax4j', 'install.json')

  it('names the launcher and the version, with rpm\'s dnf or deb\'s apt, 0644 in a folder 0755', () => {
    const res = withJar(path.join(tmp, 'res'))
    const out = path.join(tmp, 'fornax')
    for (const [arg, by] of [['1', 'dnf'], ['2', 'dnf'], ['configure', 'apt']]) {
      run(res, out, recordAt(), arg)
      expect(JSON.parse(fs.readFileSync(recordAt(), 'utf8')), arg).toEqual({ format: 1, launcher: out, version: '0.4.14', installedBy: by, package: 'fornax-studio' })
      expect(fs.statSync(recordAt()).mode & 0o777).toBe(0o644)
      expect(fs.statSync(path.dirname(recordAt())).mode & 0o777).toBe(0o755)
      expect(fs.readdirSync(path.dirname(recordAt()))).toEqual(['install.json'])
    }
  })

  it('writes a launcher path JSON can read, quotes and all', () => {
    const res = withJar(path.join(tmp, 'res'))
    const out = path.join(tmp, 'a "b" \\ c', 'fornax')
    fs.mkdirSync(path.dirname(out))
    run(res, out, recordAt(), '1')
    expect(JSON.parse(fs.readFileSync(recordAt(), 'utf8')).launcher).toBe(out)
  })

  it('writes none beside someone else\'s fornax, or without the scriptlet\'s argument', () => {
    const res = withJar(path.join(tmp, 'res'))
    const out = path.join(tmp, 'fornax')
    fs.writeFileSync(out, '#!/bin/sh\necho theirs\n')
    run(res, out, recordAt(), '1')
    expect(fs.existsSync(recordAt())).toBe(false)
    fs.rmSync(out)
    run(res, out)
    expect(fs.existsSync(recordAt())).toBe(false)
    run(res, out, recordAt(), '')  // a record but no word from rpm or dpkg: neither dnf's nor apt's
    expect(fs.existsSync(recordAt())).toBe(false)
  })

  it('leaves out a version it can\'t put in JSON as it is', () => {
    const res = withJar(path.join(tmp, 'res'), '0.4.14", "launcher": "x')
    const out = path.join(tmp, 'fornax')
    run(res, out, recordAt(), '1')
    expect(JSON.parse(fs.readFileSync(recordAt(), 'utf8'))).toEqual({ format: 1, launcher: out, installedBy: 'dnf', package: 'fornax-studio' })
  })

  it('replaces its own record, never another package\'s', () => {
    const out = path.join(tmp, 'fornax')
    run(withJar(path.join(tmp, 'old'), '0.4.13'), out, recordAt(), '1')
    run(withJar(path.join(tmp, 'new'), '0.4.14'), out, recordAt(), '2')
    expect(JSON.parse(fs.readFileSync(recordAt(), 'utf8')).version).toBe('0.4.14')
    const theirs = '{"format": 1, "launcher": "/usr/bin/fornax", "version": "0.5.0", "installedBy": "dnf", "package": "fornax4j"}\n'
    fs.writeFileSync(recordAt(), theirs)
    run(withJar(path.join(tmp, 'newer'), '0.4.15'), out, recordAt(), '2')
    expect(fs.readFileSync(recordAt(), 'utf8')).toBe(theirs)
  })
})

// The fornax parts of the .deb's and .rpm's scripts, run with the app's folder, /usr/bin/fornax and /usr/share/fornax4j
// in a temporary folder. electron-builder fills in the ${...} macros; here the one they use is filled in the same way.
describe('build/linux/after-install.tpl and after-remove.tpl: the machine\'s install record', () => {
  const part = tpl => fs.readFileSync(path.join(here, 'build', 'linux', tpl), 'utf8').split('\n# The fornax command')[1]
  const script = (tpl, { app, bin, share }) => {
    const text = '#!/bin/bash\n# The fornax command' + part(tpl)
    const file = path.join(tmp, `${tpl}.sh`)
    fs.writeFileSync(file, text.replaceAll('/opt/${sanitizedProductName}', app).replaceAll('/usr/bin/fornax', bin).replaceAll('/usr/share/fornax4j', share))
    return file
  }
  const layout = () => {
    const app = path.join(tmp, 'opt', 'Fornax Studio')
    const res = resources(path.join(app, 'resources'))
    fs.writeFileSync(path.join(res, 'server', 'fornax-cli', 'lib', 'fornax-cli-0.4.14.jar'), '')
    fs.writeFileSync(path.join(res, 'server', 'fornax-studio-server.jar'), '')
    fs.copyFileSync(helper, path.join(res, 'fornax-launcher.sh'))
    return { app, bin: path.join(tmp, 'bin', 'fornax'), share: path.join(tmp, 'share', 'fornax4j') }
  }
  const sh = (file, arg) => execFileSync('bash', [file, arg], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

  it('after-install writes it after /usr/bin/fornax, dnf\'s for rpm and apt\'s for deb', () => {
    const at = layout()
    fs.mkdirSync(path.dirname(at.bin))
    sh(script('after-install.tpl', at), '1')
    expect(k.launcherState(at.bin)).toBe('studio')
    expect(JSON.parse(fs.readFileSync(path.join(at.share, 'install.json'), 'utf8'))).toEqual({ format: 1, launcher: at.bin, version: '0.4.14', installedBy: 'dnf', package: 'fornax-studio' })
    sh(script('after-install.tpl', at), 'configure')
    expect(JSON.parse(fs.readFileSync(path.join(at.share, 'install.json'), 'utf8')).installedBy).toBe('apt')
  })

  it('after-remove removes Studio\'s once the app has gone, and keeps it on an upgrade', () => {
    const at = layout()
    fs.mkdirSync(path.dirname(at.bin))
    sh(script('after-install.tpl', at), '1')
    sh(script('after-remove.tpl', at), '1')  // an upgrade: the new version's files are in place
    expect(fs.existsSync(path.join(at.share, 'install.json'))).toBe(true)
    fs.rmSync(path.join(at.app, 'resources', 'server', 'fornax-studio-server.jar'))
    sh(script('after-remove.tpl', at), '0')
    expect(fs.existsSync(path.join(at.share, 'install.json'))).toBe(false)
    expect(fs.existsSync(at.bin)).toBe(false)
  })

  it('after-remove leaves another package\'s record', () => {
    const at = layout()
    fs.mkdirSync(at.share, { recursive: true })
    const theirs = '{"format": 1, "launcher": "/usr/bin/fornax", "installedBy": "dnf", "package": "fornax4j"}\n'
    fs.writeFileSync(path.join(at.share, 'install.json'), theirs)
    fs.rmSync(path.join(at.app, 'resources', 'server', 'fornax-studio-server.jar'))
    sh(script('after-remove.tpl', at), 'remove')
    expect(fs.readFileSync(path.join(at.share, 'install.json'), 'utf8')).toBe(theirs)
  })

  it('adds no ${...} of its own, which electron-builder would take for a macro', () => {
    for (const tpl of ['after-install.tpl', 'after-remove.tpl'])
      expect(part(tpl).match(/\$\{[^}]*\}/g).every(m => m === '${sanitizedProductName}'), tpl).toBe(true)
  })
})

// fornax-cli's own launcher, when npm run server:build has put it in server/: rendered, it runs the java it names with
// the jars and natives it names.
describe.skipIf(!fs.existsSync(realTemplate))('fornax-cli\'s bin/fornax', () => {
  it('runs on the java, jars and natives the menu item writes in', () => {
    const res = resources(path.join(tmp, 'Fornax Studio'), { template: fs.readFileSync(realTemplate, 'utf8') })
    const java = path.join(res, 'server', 'jre', 'bin', 'java')
    fs.writeFileSync(java, '#!/bin/sh\nprintf "%s\\n" "natives=$FORNAX_LIBRARY_PATH" "$@"\n', { mode: 0o755 })
    const file = path.join(tmp, 'bin', 'fornax')
    k.writeLauncher(file, k.launcherFor(k.bundledCli({ roots: [res] })))
    const env = { PATH: '/usr/bin:/bin' }
    const lines = execFileSync(file, ['list'], { encoding: 'utf8', env }).trim().split('\n')
    expect(lines).toEqual([
      `natives=${path.join(res, 'server', 'native')}`, '--enable-native-access=ALL-UNNAMED',
      // the launcher names itself, so a server it starts with --detach is started through it
      `-Dfornax.launcher=${file}`,
      '-cp', `${path.join(res, 'server', 'fornax-cli', 'lib')}/*`, 'org.fornax4j.cli.Main', 'list',
    ])
  })
})
