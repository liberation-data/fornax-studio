// log.cjs: the desktop app's log: its own lines, its backend's and its server's, in a file and in memory, and the last of
// them for the Logs window. Tokens are taken out before a line is kept anywhere. Apart from main.cjs, for the tests.
const fs = require('fs');

const MAX_LINE = 8192;      // what of a line is kept
const MAX_PENDING = 65536;  // what of a line is read, before what is kept is cut from it
const MAX_LINES = 5000;
const MAX_CHARS = 2 * 1024 * 1024;
const PAGE_BYTES = 256 * 1024;
const REDACTED = '[redacted]';

const TOKENS = [
  [/\bhf_[A-Za-z0-9]{8,}/g, REDACTED],
  [/\b(Bearer|Basic)\s+[\w.~+/=-]{8,}/gi, `$1 ${REDACTED}`],
  [/(x-fornax-studio-secret|FORNAX_STUDIO_SECRET|HF_TOKEN|HUGGING_FACE_HUB_TOKEN)(["']?\s*[:=]\s*["']?)[^\s"',;]+/gi, `$1$2${REDACTED}`],
  [/([?&"'](?:access_|auth_)?token["']?\s*[:=]\s*["']?)[^\s"'&,;}]{6,}/gi, `$1${REDACTED}`],
];

/** Takes the tokens out of text: the ones added, however they are written in a URL too, and any that look like one. */
function redactor(known = []) {
  const secrets = new Set();
  const add = secret => {
    if (typeof secret !== 'string' || secret.trim().length < 6) return;
    secrets.add(secret.trim());
    secrets.add(encodeURIComponent(secret.trim()));
  };
  known.forEach(add);
  const redact = text => {
    let out = text;
    for (const secret of [...secrets].sort((a, b) => b.length - a.length)) out = out.replaceAll(secret, REDACTED);
    for (const [token, instead] of TOKENS) out = out.replace(token, instead);
    return out;
  };
  return { add, redact };
}

// Terminal colours and cursor moves, then what else doesn't print, and what would make text read in another order. Before redact:
// one in the middle of a token would hide it.
// eslint-disable-next-line no-control-regex
const plain = text => text.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07]*\x07/g, '').replace(/[\x00-\x08\x0a-\x1f\x7f‪-‮⁦-⁩]/g, '');
const cut = text => (text.length > MAX_LINE ? `${text.slice(0, MAX_LINE)}… (cut)` : text);

/** What an engine's or a server's line says of itself: they write everything to one stream, so the stream doesn't tell. */
function levelOf(text, before = 'info') {
  if (/^\s+at \S|^Caused by:|^\s+\.\.\. \d+ more/.test(text)) return before;
  if (/\b(error|exception|fatal|failed|failure|panic|aborted|crashed|severe|unable to)\b/i.test(text) || /[a-z](Error|Exception)\b/.test(text)) return 'error';
  if (/\bwarn(ing)?\b/i.test(text)) return 'warn';
  return 'info';
}

/** Whole lines from a stream's chunks. A line too long to hold is cut, so one that never ends holds no memory. */
function lineSplitter(onLine) {
  const decoder = new TextDecoder();
  let pending = '';
  let skipping = false;
  const take = text => {
    const lines = text.split(/\r\n|\n|\r/);
    lines.forEach((line, i) => {
      const last = i === lines.length - 1;
      if (!skipping) pending += line.slice(0, MAX_PENDING - pending.length);
      if (pending.length >= MAX_PENDING) skipping = true;
      if (last) return;
      if (pending.trim()) onLine(pending);
      pending = '';
      skipping = false;
    });
  };
  return {
    write: chunk => take(decoder.decode(chunk, { stream: true })),
    end() {
      take(decoder.decode());
      if (pending.trim()) onLine(pending);
      pending = '';
    },
  };
}

const TAGS = { studio: '[Electron]', backend: '[fornax]', server: '[Next.js]' };
const LINE = /^\[(\d{4}-\d\d-\d\dT[\d:.]+Z)\] (?:(ERROR|WARN): )?(?:\[(fornax|Next\.js|Next\.js Error|Electron)\] ?)?(.*)$/s;

/** A line of the file as an entry; one that isn't in the log's own form goes on from the line before. */
function parseLine(line, before) {
  const m = LINE.exec(line);
  if (!m) return { time: before?.time ?? null, level: before?.level ?? 'info', source: before?.source ?? 'studio', text: cut(plain(line)) };
  const source = m[3] === 'fornax' ? 'backend' : m[3]?.startsWith('Next') ? 'server' : 'studio';
  const text = cut(plain(m[4]));
  // Logs from before this one called all a process wrote to stderr an error, which is where the engines write everything.
  const level = source === 'studio' ? (m[2] === 'ERROR' ? 'error' : m[2] === 'WARN' ? 'warn' : 'info') : levelOf(text, before?.level);
  return { time: m[1], level, source, text };
}

/** The lines of the file that end at `before` (its end, when null): a page of them, read from the end, and where they start. */
function readPage(file, before, redact, pageBytes = PAGE_BYTES) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size;
    // Cut short since: what is there now isn't what was before.
    if (before > size) return { entries: [], start: 0 };
    const end = before === null ? size : Math.max(0, before);
    const start = Math.max(0, end - pageBytes);
    const buffer = Buffer.alloc(end - start);
    let got = 0;
    while (got < buffer.length) {
      const n = fs.readSync(fd, buffer, got, buffer.length - got, start + got);
      if (!n) break;
      got += n;
    }
    // Whole lines only: half of one could be half of a token. A page that is all one line has none, and the next goes on before it.
    const first = start === 0 ? 0 : buffer.indexOf(10) + 1;
    const from = start > 0 && first === 0 ? buffer.length : first;
    // A page that ends inside a line leaves that out, too.
    const to = end < size ? Math.min(got, buffer.lastIndexOf(10) + 1) : got;
    const entries = [];
    for (let at = from; at < to;) {
      const next = buffer.indexOf(10, at);
      const stop = next < 0 || next > to ? to : next;
      const line = buffer.toString('utf8', at, stop);
      if (line.trim()) entries.push({ ...parseLine(redact(plain(line.slice(0, MAX_PENDING))), entries.at(-1)), at: start + at });
      at = stop + 1;
    }
    return { entries, start: start + (from === buffer.length ? 0 : from) };
  } catch {
    return { entries: [], start: 0 };
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

/** The log. `add` keeps a line; `stream` takes a process's output; `window` is the Logs window's side of it. */
function createLog({ file, redact, echo = () => {}, now = () => new Date(), maxLines = MAX_LINES, maxChars = MAX_CHARS, liveEveryMs = 200 }) {
  let fd = null;
  try {
    fd = fs.openSync(file, 'a', 0o600);
    fs.fchmodSync(fd, 0o600);  // the user's alone, new or not
  } catch {
    // No file to keep it in: in memory, then.
  }
  let seq = 0;
  let kept = [];
  let chars = 0;
  let unwritten = [];
  let listener = null;
  let live = [];
  let dropped = 0;
  let timer = null;

  // The file is written once a turn of the event loop, not once a line, which an engine's thousands would make slow.
  const flush = () => {
    const batch = unwritten;
    unwritten = [];
    if (!batch.length || fd === null) return;
    const chunks = batch.map(e => Buffer.from(`[${e.time}] ${e.level === 'info' ? '' : `${e.level.toUpperCase()}: `}${TAGS[e.source]} ${e.text}\n`));
    try {
      const all = Buffer.concat(chunks);
      fs.writeSync(fd, all);
      let at = fs.fstatSync(fd).size - all.length;
      batch.forEach((e, i) => {
        e.at = at;
        at += chunks[i].length;
      });
    } catch {
      // A full disk loses the file's lines, not the app.
    }
  };

  const sendLive = () => {
    timer = null;
    if (!listener || (!live.length && !dropped)) return;
    flush();  // so each line says where it is
    const lines = live;
    const missed = dropped;
    live = [];
    dropped = 0;
    listener({ lines, dropped: missed });
  };

  const add = (level, source, text) => {
    const entry = { n: ++seq, time: now().toISOString(), level, source, text: cut(redact(plain(text.replace(/\r\n|\n|\r/g, ' ⏎ ')))) };
    echo(entry);
    kept.push(entry);
    chars += entry.text.length;
    // Trimmed a tenth at a time: one from the front of a long array for each line would be slow.
    if (kept.length > maxLines * 1.1 || chars > maxChars * 1.1) {
      let from = 0;
      while (kept.length - from > maxLines || chars > maxChars) chars -= kept[from++].text.length;
      kept = kept.slice(from);
    }
    if (!unwritten.length) setImmediate(flush);
    unwritten.push(entry);
    if (listener) {
      live.push(entry);
      if (live.length > maxLines) {
        dropped += live.length - maxLines / 2;
        live = live.slice(-maxLines / 2);
      }
      timer ??= setTimeout(sendLive, liveEveryMs);
    }
    return entry;
  };

  const shown = ({ n, time, level, source, text, at }) => ({ n, time, level, source, text, ...(at === undefined ? {} : { at }) });
  return {
    add, flush, file,
    stream(source) {
      let level = 'info';
      return lineSplitter(line => {
        level = levelOf(plain(line), level);
        add(level, source, line);
      });
    },
    /** What is in memory, and, from now on, what is added, in batches. `older` is where the file goes on from. */
    follow(onLines) {
      flush();
      live = [];
      dropped = 0;
      listener = batch => onLines({ lines: batch.lines.map(shown), dropped: batch.dropped });
      return { lines: kept.map(shown), older: kept.find(e => e.at !== undefined)?.at ?? null };
    },
    unfollow() {
      listener = null;
      clearTimeout(timer);
      timer = null;
      live = [];
    },
    page: before => readPage(file, before, redact),
    close() {
      flush();
      if (fd !== null) fs.closeSync(fd);
      fd = null;
    },
  };
}

/** The Logs window's messages: only the studio's page may ask, and it names no file: the log's own is the only one there is. */
function logWindow({ ipcMain, fromStudio, log, backend, openPath }) {
  let page = null;
  const send = (channel, what) => {
    if (page && !page.isDestroyed()) page.send(channel, what);
  };
  const stop = contents => {
    if (page !== contents) return;
    page = null;
    log.unfollow();
  };
  ipcMain.handle('studio:logs', event => {
    if (!fromStudio(event)) return null;
    page = event.sender;
    return { ...log.follow(batch => send('studio:logs-lines', batch)), backend: backend() };
  });
  ipcMain.on('studio:logs-stop', event => stop(event.sender));
  ipcMain.handle('studio:logs-older', (event, before) => (fromStudio(event) && Number.isSafeInteger(before) && before >= 0 ? log.page(before) : null));
  ipcMain.handle('studio:logs-open', event => {
    if (!fromStudio(event)) return null;
    log.flush();
    return openPath(log.file);
  });
  return {
    backendChanged: () => send('studio:logs-backend', backend()),
    watch(contents) {
      contents.on('did-start-navigation', details => {
        if (details.isMainFrame && !details.isSameDocument) stop(contents);
      });
      contents.on('render-process-gone', () => stop(contents));
      contents.on('destroyed', () => stop(contents));
    },
  };
}

module.exports = { createLog, logWindow, redactor, lineSplitter, levelOf, parseLine, readPage, MAX_LINE, REDACTED };
