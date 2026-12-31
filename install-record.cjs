// install-record.cjs: the account's install record (fornax4j#1457), ~/.local/share/fornax/install.json under the
// account's home, which fornax-api's SharedServer reads to find the launcher it starts the shared server with. Studio
// writes it at each launch, naming the launcher it renders into its own settings folder (main.cjs's sharedLauncher) and
// `app`, the folder that launcher points into: when the app moves or is removed, that folder is gone, and fornax-api
// passes the record over and says "open Fornax4j Studio once to fix this". Studio's next launch writes it again.
//
// It writes one only where there is none, or where the one there is its own ("installedBy": "fornax-studio"), so an
// install.sh install's record is left alone, and only when it would change. Where dnf or apt installed Studio, the
// package writes the machine's record (/usr/share/fornax4j/install.json, build/linux/fornax-launcher.sh), so there is
// none for the account. Apart from main.cjs, which needs Electron, so a test can drive it.
const fs = require('node:fs');
const path = require('node:path');

const INSTALLED_BY = 'fornax-studio';

/**
 * Where the account's record goes: ~/.local/share/fornax/install.json under `home`, the account's home as the OS records
 * it (os.userInfo().homedir, not HOME), on Linux and macOS alike. Null on Windows: fornax-api doesn't read a record there
 * yet. TODO(windows): the same rule later, a record under %LOCALAPPDATA%\Fornax4j that Studio rewrites at each launch.
 */
function recordFile({ platform, home }) {
  if (platform !== 'linux' && platform !== 'darwin') return null;
  return path.join(home, '.local', 'share', 'fornax', 'install.json');
}

/**
 * The folder the launcher depends on, from `root`, where the app's files are (bundledCli's root): on macOS the .app
 * bundle around it; elsewhere the folder the app runs from, its resources folder's. Never somewhere that goes away when
 * the app quits (a disk image, a translocated copy, an AppImage's mount): main.cjs writes no record from there.
 */
function appFolder({ platform, root }) {
  if (platform === 'darwin') {
    for (let dir = root; dir !== path.dirname(dir); dir = path.dirname(dir)) if (dir.endsWith('.app')) return dir;
  }
  return path.dirname(root);
}

/** The bundled server's version: that of the fornax command's own jar (lib/fornax-cli-<version>.jar), else null. */
function bundledVersion({ lib }) {
  let names;
  try { names = fs.readdirSync(lib); } catch { return null; }
  for (const name of names) {
    const m = /^fornax-cli-(\d[\w.+-]*)\.jar$/.exec(name);
    if (m) return m[1];
  }
  return null;
}

/** The record, in format 1: no version when it isn't known. */
function recordFor({ launcher, version, app, now = new Date() }) {
  return { format: 1, launcher, ...(version ? { version } : {}), installedBy: INSTALLED_BY, app, installedAt: now.toISOString() };
}

/** A record's content apart from installedAt, to tell whether a write would change it. */
const content = record => JSON.stringify(Object.entries(record).filter(([k]) => k !== 'installedAt').sort(([a], [b]) => (a < b ? -1 : 1)));

/** Makes dir and the folders above it that aren't there, each 0755 whatever the umask. */
function makeFolders(dir) {
  const missing = [];
  for (let d = dir; !fs.existsSync(d); d = path.dirname(d)) missing.unshift(d);
  for (const d of missing) {
    fs.mkdirSync(d, { mode: 0o755 });
    fs.chmodSync(d, 0o755);
  }
}

/**
 * Writes record to file: 'written'; 'unchanged' when the one there is its own and says the same, installedAt apart;
 * 'theirs' when what is there isn't a record of Studio's (another installer's, one that can't be read, a link), which is
 * left as it is. Atomically (a temporary file beside it, then a rename), 0644, in folders it makes 0755, as fornax-api
 * refuses a record that group or others may write. Throws when it can't be written.
 */
function writeRecord(file, record) {
  let stat = null;
  try { stat = fs.lstatSync(file); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (stat) {
    if (!stat.isFile()) return 'theirs';
    let kept;
    try { kept = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return 'theirs'; }
    if (!kept || typeof kept !== 'object' || kept.installedBy !== INSTALLED_BY) return 'theirs';
    if (content(kept) === content(record)) return 'unchanged';
  }
  makeFolders(path.dirname(file));
  const tmp = `${file}.fornax-studio-${process.pid}`;
  try {
    fs.writeFileSync(tmp, `${JSON.stringify(record)}\n`, { mode: 0o644 });
    fs.chmodSync(tmp, 0o644);
    fs.renameSync(tmp, file);
  } catch (error) {
    fs.rmSync(tmp, { force: true });
    throw error;
  }
  return 'written';
}

/**
 * The record Studio writes at launch, for `launcher` (its own, rendered from `cli`, bundledCli's), and what became of it:
 * { file, result } with result 'written', 'unchanged', 'theirs', 'skipped' (no record here: Windows, a package's install,
 * which the machine's record covers, or no launcher) or 'failed', with the error. Never throws: Studio runs without it.
 */
function accountRecord({ platform, home, packageManager, cli, launcher, now = new Date() }) {
  const file = recordFile({ platform, home });
  if (!file || packageManager || !cli || !launcher) return { file, result: 'skipped' };
  try {
    const record = recordFor({ launcher, version: bundledVersion(cli), app: appFolder({ platform, root: cli.root }), now });
    return { file, result: writeRecord(file, record) };
  } catch (error) {
    return { file, result: 'failed', error };
  }
}

module.exports = { INSTALLED_BY, recordFile, appFolder, bundledVersion, recordFor, writeRecord, accountRecord };
