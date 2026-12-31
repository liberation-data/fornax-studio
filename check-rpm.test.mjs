import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'

// scripts/check-rpm.sh with stand-ins for rpm and dnf, and a folder for /usr/bin. An "rpm" is a path that ends in its version.
const tmp = mkdtempSync(path.join(os.tmpdir(), 'check-rpm-'))
afterAll(() => rmSync(tmp, { recursive: true, force: true }))
const usrBin = path.join(tmp, 'usr/bin'), stubs = path.join(tmp, 'stubs'), calls = path.join(tmp, 'calls')
const share = path.join(tmp, 'usr/share/fornax-studio'), machine = path.join(tmp, 'usr/share/fornax4j')
const script = path.join(tmp, 'check-rpm.sh')
mkdirSync(stubs)
const stub = (name, body) => writeFileSync(path.join(stubs, name), `#!/bin/bash\n${body}\n`, { mode: 0o755 })
stub('rpm', `case "$*" in *NAME*) echo fornax-studio ;; *) echo "\${@: -1}" | sed 's|.*/||' ;; esac`)
stub('dnf', `case "$*" in *" install "*) verb=install ;; *" remove "*) verb=remove ;; esac
last="\${@: -1}"; echo "$verb \${last##*/}" >> "$CALLS"
n=$(wc -l < "$CALLS"); if [ "$n" = "$AT" ]; then echo "$SAYS"; [ -z "$FAIL" ] || exit 1; fi
if [ $verb = remove ]; then rm -f "$BIN/fornax" "$BIN/fornax-studio"; [ -n "$KEEP_MARKER" ] || rm -f "$SHARE/installed-by-package"; [ -n "$KEEP_RECORD" ] || rm -f "$MACHINE/install.json"; [ -z "$LEAVE" ] || [ "$n" -lt "$LEAVE_FROM" ] || ln -s /nonexistent "$BIN/$LEAVE"; exit 0; fi
mkdir -p "$SHARE"; printf 'manager=%s\\npackage=fornax-studio\\nprefix=/opt/Fornax Studio\\n%s\\n' "$MANAGER" "$SETUP" > "$SHARE/installed-by-package"
printf '#!/bin/sh\\n%s\\necho fornax %s\\n' "$MARKER" "\${last##*/}" > "$BIN/fornax"; chmod +x "$BIN/fornax"
if [ -n "$RECORD_BY" ]; then mkdir -p "$MACHINE"; printf '{"format": 1, "launcher": "%s", "version": "%s", "installedBy": "%s", "package": "%s"}\\n' "$BIN/fornax$RECORD_LAUNCHER" "\${last##*/}" "$RECORD_BY" "$RECORD_PACKAGE" > "$MACHINE/install.json"; chmod "$RECORD_MODE" "$MACHINE/install.json"; fi
rm -f "$BIN/fornax-studio"; [ "$n" = "$UNLINKED" ] || ln -s /bin/sh "$BIN/fornax-studio"
exit 0`)
writeFileSync(script, readFileSync('scripts/check-rpm.sh', 'utf8').replaceAll('/usr/bin', usrBin)
  .replaceAll('/usr/share/fornax-studio', share).replaceAll('/usr/share/fornax4j', machine).replaceAll('/tmp/dnf.log', path.join(tmp, 'dnf.log')))

const run = (versions, env = {}) => {
  rmSync(usrBin, { recursive: true, force: true }); mkdirSync(usrBin, { recursive: true }); writeFileSync(calls, '')
  rmSync(share, { recursive: true, force: true }); rmSync(machine, { recursive: true, force: true })
  const r = spawnSync('bash', [script, ...versions.map(v => `/rpms/${v}`)], { encoding: 'utf8',
    env: { PATH: `${stubs}:/usr/bin:/bin`, BIN: usrBin, SHARE: share, MACHINE: machine, RECORD_BY: 'dnf', RECORD_PACKAGE: 'fornax-studio', RECORD_MODE: '644', RECORD_LAUNCHER: '', KEEP_RECORD: '', CALLS: calls, MARKER: '# fornax-studio-launcher', MANAGER: 'dnf', SETUP: 'setup=https://packages.liberation-data.com', KEEP_MARKER: '',
      AT: '', SAYS: '', FAIL: '', LEAVE: '', LEAVE_FROM: '1', UNLINKED: '', ...env } })
  return { ok: r.status === 0, out: r.stdout + r.stderr, calls: readFileSync(calls, 'utf8').trim().split('\n') }
}

describe('scripts/check-rpm.sh', () => {
  it('installs, removes, and upgrades from each older package', () => {
    const r = run(['0.10.0', '0.2.1', '0.9.0'], { FORNAX_VERSION: '0.10.0' })
    expect(r.ok, r.out).toBe(true)
    expect(r.calls).toEqual(['install 0.10.0', 'remove fornax-studio', 'install 0.2.1', 'install 0.10.0', 'remove fornax-studio',
      'install 0.9.0', 'install 0.10.0', 'remove fornax-studio'])
  })
  it('skips a package that isn’t older', () => {
    const r = run(['0.10.0', '0.10.0', '0.11.0'])
    expect(r.ok, r.out).toBe(true)
    expect(r.calls).toEqual(['install 0.10.0', 'remove fornax-studio'])
  })
  it('fails when dnf does, at any step', () => {
    for (const AT of ['1', '2', '3', '4', '5']) expect(run(['0.3.2', '0.2.1'], { AT, FAIL: '1' }).ok, AT).toBe(false)
  })
  it('fails on a scriptlet that does, though dnf doesn’t', () => {
    for (const SAYS of ['[RPM] %post(fornax-studio-0.3.2-1.x86_64) scriptlet failed, exit status 1',
      '>>> Non-critical error in post-install scriptlet: fornax-studio-0:0.3.2-1.x86_64'])
      for (const AT of ['1', '2', '4']) expect(run(['0.3.2', '0.2.1'], { AT, SAYS }).ok, `${SAYS} at ${AT}`).toBe(false)
  })
  it('fails without the app’s link, new or after an upgrade', () => {
    for (const UNLINKED of ['1', '4']) expect(run(['0.3.2', '0.2.1'], { UNLINKED }).out).toMatch(/no .*fornax-studio/)
  })
  it('fails on a fornax command that isn’t the package’s, or is another version', () => {
    expect(run(['0.3.2'], { MARKER: '# another' })).toMatchObject({ ok: false, out: expect.stringMatching(/isn't the package's/) })
    expect(run(['0.3.2'], { FORNAX_VERSION: '0.3.3' })).toMatchObject({ ok: false, out: expect.stringMatching(/expected 0.3.3/) })
  })
  it('fails without dnf’s installed-by-package marker, or when removing it leaves the marker', () => {
    expect(run(['0.3.2'], { MANAGER: 'apt' })).toMatchObject({ ok: false, out: expect.stringMatching(/installed-by-package isn't dnf's/) })
    expect(run(['0.3.2'], { SETUP: '' })).toMatchObject({ ok: false, out: expect.stringMatching(/installed-by-package isn't dnf's/) })
    expect(run(['0.3.2'], { KEEP_MARKER: '1' })).toMatchObject({ ok: false, out: expect.stringMatching(/removed: .*installed-by-package is still there/) })
  })
  it('fails without the machine\'s install record (fornax4j#1457), dnf\'s, 0644, or when removing it leaves the record', () => {
    expect(run(['0.3.2'], { RECORD_BY: '' })).toMatchObject({ ok: false, out: expect.stringMatching(/fornax4j\/install.json isn't dnf's/) })
    expect(run(['0.3.2'], { RECORD_BY: 'apt' })).toMatchObject({ ok: false, out: expect.stringMatching(/fornax4j\/install.json isn't dnf's/) })
    expect(run(['0.3.2'], { RECORD_PACKAGE: 'fornax4j' })).toMatchObject({ ok: false, out: expect.stringMatching(/fornax4j\/install.json isn't dnf's/) })
    expect(run(['0.3.2'], { RECORD_LAUNCHER: '-other' })).toMatchObject({ ok: false, out: expect.stringMatching(/fornax4j\/install.json isn't dnf's/) })
    expect(run(['0.3.2'], { RECORD_MODE: '664' })).toMatchObject({ ok: false, out: expect.stringMatching(/fornax4j\/install.json isn't dnf's/) })
    expect(run(['0.3.2'], { KEEP_RECORD: '1' })).toMatchObject({ ok: false, out: expect.stringMatching(/removed: .*fornax4j\/install.json is still there/) })
  })
  it('fails on what removing it leaves', () => {
    for (const LEAVE of ['fornax', 'fornax-studio'])  // a dangling link, which -e doesn't see
      for (const [LEAVE_FROM, when] of [['2', 'removed'], ['5', 'removed after 0.2.1']])
        expect(run(['0.3.2', '0.2.1'], { LEAVE, LEAVE_FROM }), LEAVE).toMatchObject({ ok: false, out: expect.stringContaining(`${when}: ${usrBin}/${LEAVE} is still there`) })
  })
})
