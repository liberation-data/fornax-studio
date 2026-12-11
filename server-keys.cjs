// server-keys.cjs: the key other apps on this computer use to reach the Fornax4j Server that Studio's backend runs inside
// itself (FORNAX_STUDIO_ENGINE=server, fornax4j#728 step 4). The server reads named keys from <home>/server/keys, which
// holds each key's SHA-256, never the key; so the app keeps the key itself, encrypted by the OS keychain as the Hub
// token is (hub-token.cjs), for Settings to show. With no keychain there is no key: it is never kept in plain text.
//
// The server refuses to start on a keys file someone else could swap or write (fornax4j's KeysFile and ApiKeys, after
// sshd's StrictModes), so the app writes one only where that check would pass, and otherwise says why in one line and
// writes nothing: Studio runs, and other apps can't connect until the folder is fixed.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

/** The key's name in the file. A name is a label in the server's log; every key may do everything. */
const NAME = 'studio-apps';

/** A key as `fornax server keys add` makes one: fxk_ and 32 random bytes, base64url without padding. */
const newKey = (randomBytes = crypto.randomBytes) => `fxk_${randomBytes(32).toString('base64url')}`;

/** The file's line for a key: its SHA-256 (of the whole key, fxk_ included), with the date it was made. */
const hashOf = key => `sha256:${crypto.createHash('sha256').update(key, 'utf8').digest('hex')}`;
const keyLine = (key, today) => `${NAME} ${hashOf(key)} created=${today}`;

/** Today as an ISO local date (YYYY-MM-DD), as the server's LocalDate.now() writes it. */
function localDate(now = new Date()) {
  const pad = n => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/**
 * Why the server would refuse a keys file at `file`, or null when it wouldn't. As its walk does (fornax4j's
 * ApiKeys.walk, after sshd's StrictModes), the folder's path is resolved name by name, links followed to what they name:
 * every folder a name is looked up in must be root's or the user's and not writable by group or others (a sticky one
 * such as /tmp aside), and every link on the way root's or the user's. The file's own folder may not be shared even
 * when sticky, and the file, when there, is a regular file of root's or the user's that group and others can't write
 * (not a link: Studio won't write through one). Not on Windows, which has no such modes (nor does the server check there).
 */
function unsafeKeysPath(file, { uid = process.getuid?.(), fsImpl = fs, platform = process.platform } = {}) {
  if (platform === 'win32' || uid == null) return null;
  const ours = st => st.uid === 0 || st.uid === uid;
  const writable = st => (st.mode & 0o022) !== 0;
  const sticky = st => (st.mode & 0o1000) !== 0;
  const chmod = p => `its group or others may write ${p} (chmod go-w '${p}')`;
  const absolute = path.resolve(file);
  const names = path.dirname(absolute).split(path.sep).filter(Boolean);
  let at = path.sep;
  let st;
  try {
    const checked = new Set();
    let links = 0;
    while (names.length) {
      const name = names.shift();
      if (name === '.') continue;
      if (name === '..') { at = path.dirname(at); continue; }
      if (!checked.has(at)) {
        checked.add(at);
        st = fsImpl.lstatSync(at);
        if (!st.isDirectory()) return `${at} isn't a directory`;
        if (!ours(st)) return `${at} belongs to someone else`;
        if (writable(st) && !sticky(st)) return chmod(at);
      }
      const next = path.join(at, name);
      st = fsImpl.lstatSync(next);
      if (!st.isSymbolicLink()) { at = next; continue; }
      if (++links > 40) return `${absolute} has too many links on its path`;
      if (!ours(st)) return `${next} is a link someone else owns`;
      const target = fsImpl.readlinkSync(next);
      names.unshift(...target.split(path.sep).filter(Boolean));
      if (path.isAbsolute(target)) at = path.sep;
    }
    st = fsImpl.lstatSync(at);
  } catch (error) {
    return `${at} can't be read (${error.code ?? error.message})`;
  }
  if (!st.isDirectory()) return `${at} isn't a directory`;
  if (!ours(st)) return `${at} belongs to someone else`;
  if (writable(st)) return chmod(at);
  try {
    st = fsImpl.lstatSync(absolute);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    return `${absolute} can't be read (${error.code ?? error.message})`;
  }
  if (!st.isFile()) return `${absolute} isn't a regular file`;
  if (!ours(st)) return `${absolute} belongs to someone else`;
  if (writable(st)) return chmod(absolute);
  return null;
}

/**
 * Makes sure <home>/server/keys lets the app's key in, before the backend starts (the server reads the file at start).
 * `store` keeps the key encrypted (hub-token.cjs's tokenStore). A home or server folder made here is 0700 from the start;
 * one already there is the user's choice and is never changed. Other lines in the file (keys added with `fornax server
 * keys add`) stay as they are. Resolves to what happened, in one line for the log, never naming the key, and whether the server takes the key kept
 * (`usable`).
 */
function ensureAppKey({ home, store, now = new Date(), randomBytes = crypto.randomBytes, uid, fsImpl = fs, platform } = {}) {
  if (!store.usable()) {
    return { written: false, usable: false, says: 'No key for other apps: this system has no keychain to keep one in, so the server takes only Studio\'s own requests.' };
  }
  const dir = path.join(home, 'server');
  const file = path.join(dir, 'keys');
  for (const d of [home, dir]) {
    if (!fsImpl.existsSync(d)) fsImpl.mkdirSync(d, { recursive: true, mode: 0o700 });
  }
  const unsafe = unsafeKeysPath(file, { uid, fsImpl, platform });
  if (unsafe) {
    // With no file the server starts without it; a file already there it refuses, and the backend with it.
    const then = fsImpl.existsSync(file) ? 'The backend won\'t start until that is fixed.' : 'Studio runs; other apps can\'t connect until that is fixed.';
    return { written: false, usable: false, says: `No key for other apps: the server would refuse ${file}, since ${unsafe}. ${then}` };
  }
  const before = fsImpl.existsSync(file) ? fsImpl.readFileSync(file, 'utf8') : null;
  const lines = (before ?? '').split(/\r?\n/);
  const fields = l => l.trim().split(/\s+/);
  const named = lines.filter(l => fields(l)[0] === NAME);
  const kept = named[0];
  let key = store.read();
  const ours = key != null && kept != null && fields(kept)[1] === hashOf(key);
  // A line of more or fewer fields, or a second line of the name, makes the server refuse the whole file: it is written again.
  if (ours && named.length === 1 && fields(kept).length === 3 && fields(kept)[2].startsWith('created=')) {
    return { written: false, usable: true, says: `Other apps on this computer use the key in ${file}, as before.` };
  }
  // A key whose line is gone may have been revoked (`fornax server keys revoke`), as leaked: it never comes back.
  if (!ours) {
    key = newKey(randomBytes);
    store.save(key);
  }
  const others = lines.filter(l => fields(l)[0] !== NAME);
  while (others.length && others[others.length - 1].trim() === '') others.pop();
  const content = `${[...others, keyLine(key, localDate(now))].join('\n')}\n`;
  // Whole or not at all: a server that reads a half-written file refuses to start.
  // A new file ('wx'), so the mode is the one given, never that of one a crash left behind; none is left after a failure.
  const tmp = `${file}.${process.pid}.tmp`;
  fsImpl.rmSync(tmp, { force: true });
  try {
    fsImpl.writeFileSync(tmp, content, { mode: 0o600, flag: 'wx' });
    fsImpl.renameSync(tmp, file);
  } catch (error) {
    fsImpl.rmSync(tmp, { force: true });
    throw error;
  }
  return { written: true, usable: true, says: `Other apps on this computer can use the key Studio made, in ${file}.` };
}

/**
 * The key's IPC, for Settings → Other apps: `studio:server-key` tells the studio's own page whether the server takes the
 * key and the launcher's line about it, and `studio:server-key-copy` puts the key on the clipboard here, in the main
 * process, so the page never reads it (as with the Hugging Face token). `kept()` is what `ensureAppKey` said at this start,
 * with the store, or null before a start in server mode.
 */
function serverKeyIpc({ ipcMain, fromStudio, clipboard, kept }) {
  ipcMain.handle('studio:server-key', event => {
    const k = fromStudio(event) ? kept() : null;
    return k ? { usable: k.usable, says: k.says } : null;
  });
  ipcMain.handle('studio:server-key-copy', event => {
    const k = fromStudio(event) ? kept() : null;
    const key = k?.usable ? k.store?.read() : null;
    if (!key) return false;
    clipboard.writeText(key);
    return true;
  });
}

module.exports = { NAME, newKey, keyLine, localDate, unsafeKeysPath, ensureAppKey, serverKeyIpc };
