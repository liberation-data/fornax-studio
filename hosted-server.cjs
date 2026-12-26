// hosted-server.cjs: the parts of desk-server.cjs a test can drive without starting Next or Java. Studio hosted in a Desk host:
// the launch message the host writes on stdin, and the gate in front of Next's handler that proves each
// response came from this server (attestation v1, Desk's README, "A hosted app's backend"), trades the host's one-time token
// for a session cookie, and keeps /api for a signed-in page.
//
// The launch may name the host's own Java (`java`, the absolute path of its java executable, <java home>/bin/java), of at
// least package.json's deskHost.hostJava.feature and with its modules, for a host that leaves out Studio's server/jre;
// without it the backend runs on server/jre, as in the desktop app.
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

/** The workspace id the host gives Studio, and the session cookie's name in its registration. */
const WORKSPACE = 'fornax-studio';
const SESSION_COOKIE = 'fornax_studio_session';
/** The launch message is one line, at most this long. */
const MAX_LAUNCH = 64 * 1024;
/** The body of POST /desk/session: a token of at most 1024 characters, in a little JSON. */
const MAX_SESSION_BODY = 4096;

const KEY = /^[A-Za-z0-9_-]{43}$/;

class LaunchError extends Error {}

/**
 * The launch message, checked, or a LaunchError saying what is wrong (never echoing a secret). Its shape, from the host:
 * { schema: 1, deskSession: { secret, workspace, origin }, listen: { host, port },
 * fornax: { origin, key } | { engine: "shared", serverCommand? } | null, dataDir, java? }, where `java`, if given and not
 * null, is the absolute path of the host's java executable (not its Java home) to run the backend on.
 *
 * `fornax` is the host's Fornax4j server and its key; or `{ engine: "shared" }`, the Fornax4j Server this user's apps share
 * on this computer, which the backend joins, or starts when none runs (FORNAX_STUDIO_ENGINE=shared), with no other field
 * but `serverCommand`: if given, the absolute path of a regular file, not a symlink, the host's own launcher of its
 * `fornax`, which starts that server (FORNAX_STUDIO_SERVER_COMMAND); without it, only an installed Fornax4j can start it
 * (#343); or null when the host has none.
 */
function parseLaunch(line) {
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    throw new LaunchError('The launch message is not JSON.');
  }
  if (typeof message !== 'object' || message === null) throw new LaunchError('The launch message is not an object.');
  if (message.schema !== 1) throw new LaunchError(`Unknown launch schema ${JSON.stringify(message.schema)}; this Studio speaks 1.`);
  const { deskSession: session, listen, fornax, dataDir, java = null } = message;
  if (typeof listen !== 'object' || listen === null || listen.host !== '127.0.0.1' || !Number.isInteger(listen.port) || listen.port < 1 || listen.port > 65535) {
    throw new LaunchError('listen must be { host: "127.0.0.1", port } with a port from 1 to 65535.');
  }
  const origin = `http://127.0.0.1:${listen.port}`;
  if (typeof session !== 'object' || session === null || typeof session.secret !== 'string' || !KEY.test(session.secret)) {
    throw new LaunchError('deskSession.secret must be 43 characters of base64url.');
  }
  if (session.workspace !== WORKSPACE) throw new LaunchError(`deskSession.workspace must be "${WORKSPACE}".`);
  if (session.origin !== origin) throw new LaunchError(`deskSession.origin must be ${origin}, the address Studio listens on.`);
  if (typeof fornax === 'object' && fornax !== null && !Array.isArray(fornax) && Object.hasOwn(fornax, 'engine')) {
    if (fornax.engine !== 'shared') throw new LaunchError('fornax.engine must be "shared".');
    if (Object.keys(fornax).some(field => field !== 'engine' && field !== 'serverCommand')) {
      throw new LaunchError('fornax with engine "shared" takes only engine and serverCommand.');
    }
    if (Object.hasOwn(fornax, 'serverCommand') && !sharedServerCommand(fornax.serverCommand)) {
      throw new LaunchError('fornax.serverCommand must be an absolute path to a file.');
    }
  } else if (fornax !== null) {
    let url;
    try {
      url = new URL(fornax?.origin);
    } catch {
      throw new LaunchError('fornax.origin must be a URL.');
    }
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.origin !== fornax.origin) {
      throw new LaunchError('fornax.origin must be an http(s) origin, with no path or credentials.');
    }
    if (typeof fornax.key !== 'string' || !KEY.test(fornax.key)) throw new LaunchError('fornax.key must be 43 characters of base64url.');
  }
  if (typeof dataDir !== 'string' || !path.isAbsolute(dataDir)) throw new LaunchError('dataDir must be an absolute path.');
  if (java !== null && !isPlainPath(java)) {
    throw new LaunchError('java must be an absolute path to a Java of at least 25.');
  }
  return { secret: session.secret, origin, port: listen.port, fornax: launchFornax(fornax), dataDir, ...(java === null ? {} : { java }) };
}

/** The launch's `fornax`, once checked, with only the fields it may have. */
function launchFornax(fornax) {
  if (fornax === null) return null;
  if (fornax.engine === 'shared') return { engine: 'shared', ...(Object.hasOwn(fornax, 'serverCommand') ? { serverCommand: fornax.serverCommand } : {}) };
  return { origin: fornax.origin, key: fornax.key };
}

/**
 * Whether a value is an absolute path with no control characters, nor U+2028/U+2029 (the line breaks that aren't control
 * characters): spawn throws on a NUL rather than reporting it, and a line break would put lines of the launch's own into
 * Studio's log when it says the backend could not start.
 */
function isPlainPath(value) {
  return typeof value === 'string' && path.isAbsolute(value) && !/[\p{Cc}\u2028\u2029]/u.test(value);
}

/**
 * Whether the shared server's launcher is an absolute path to an existing regular file, by lstat, so a symlink is refused
 * rather than followed; a plain path, as `java`, with no space at either end, which the backend strips, so that the file
 * checked here is the one it runs.
 */
function sharedServerCommand(command) {
  if (!isPlainPath(command) || /^\s|\s$/u.test(command)) return false;
  try {
    return fs.lstatSync(command).isFile();
  } catch {
    return false;
  }
}

/** The first line of a stream, at most MAX_LAUNCH bytes; the stream stays open, as the host's lease. */
function readLine(stream, max = MAX_LAUNCH) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    const done = (error, line) => {
      stream.off('data', onData);
      stream.off('end', onEnd);
      stream.off('error', onEnd);
      if (error) reject(error);
      else resolve(line);
    };
    const onData = chunk => {
      const at = chunk.indexOf(0x0a);
      const part = at < 0 ? chunk : chunk.subarray(0, at);
      size += part.length;
      if (size > max) return done(new LaunchError(`The launch message is over ${max} bytes.`));
      chunks.push(part);
      if (at >= 0) done(null, Buffer.concat(chunks).toString('utf8'));
    };
    const onEnd = () => done(new LaunchError('stdin closed before the launch message ended.'));
    stream.on('data', onData);
    stream.on('end', onEnd);
    stream.on('error', onEnd);
  });
}

/** Every value of a cookie in a Cookie header: the host clears strays, but a request is let in if any copy is good. */
function cookieValues(header, name) {
  if (typeof header !== 'string') return [];
  return header.split(';').map(part => part.trim()).filter(part => part.startsWith(`${name}=`)).map(part => part.slice(name.length + 1));
}

/** A new session id: 32 random bytes, base64url. */
const newSessionId = () => crypto.randomBytes(32).toString('base64url');

/**
 * The request body, at most `max` bytes, or null if it is longer. A longer one is read to its end and dropped, so it can
 * still be answered; past 64 times the limit the connection is cut.
 */
function readBody(req, max) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size <= max) chunks.push(chunk);
      else if (size > max * 64) req.destroy();
    });
    req.on('end', () => resolve(size > max ? null : Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
    req.on('close', () => resolve(null));
  });
}

function send(res, status, body) {
  res.statusCode = status;
  if (body === undefined) return res.end();
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
}

/**
 * The gate in front of Next's handler: `await gate(req, res)` is true when Next should answer the request, false when the
 * gate has answered it. In the spec's order: Host and Origin (refused unanswered), the challenge's answer set before
 * anything writes, then /desk/session, and /api (and Next's image optimizer, which reaches it) only with a session.
 *
 * `desk` is @liberation-data/desk/backend; `log` gets a line per refusal, never a token, cookie or secret.
 */
function createGate({ desk, secret, origin, workspace = WORKSPACE, cookie = SESSION_COOKIE, log = () => {}, now }) {
  const seen = new desk.SpentNonces();
  const sessions = new Set();
  return async function gate(req, res) {
    // On the gate's own answers too, not only on Next's (next.config.ts): every reply is read as the type it says (#352).
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (!desk.requestAllowed({ method: req.method, host: req.headers.host, origin: req.headers.origin }, origin)) {
      log(`refused ${req.method} with Host ${JSON.stringify(req.headers.host ?? null)}, Origin ${JSON.stringify(req.headers.origin ?? null)}`);
      // Unanswered: the host cancels it.
      send(res, 403);
      return false;
    }
    const answer = await desk.answerChallenge(secret, req.headers[desk.CHALLENGE_HEADER.toLowerCase()]);
    if (answer) res.setHeader(desk.ATTESTATION_HEADER, answer);
    let path;
    try {
      path = new URL(req.url ?? '/', origin).pathname;
    } catch {
      send(res, 400, { error: 'That address is not one Studio knows.' });
      return false;
    }
    if (path === '/desk/session') {
      if (req.method !== 'POST') {
        res.setHeader('Allow', 'POST');
        send(res, 405, { error: 'POST a token here.' });
        return false;
      }
      const body = await readBody(req, MAX_SESSION_BODY);
      let token = null;
      try {
        token = body === null ? null : JSON.parse(body)?.token ?? null;
      } catch {
        token = null;
      }
      const refusal = await desk.checkToken(token, { secret, workspace, origin, requestOrigin: req.headers.origin, seen, ...(now ? { now: now() } : {}) });
      if (refusal !== null) {
        log(`refused a sign-in: ${refusal}`);
        send(res, 403, { error: 'This workspace did not let Studio sign in.' });
        return false;
      }
      const id = newSessionId();
      sessions.add(id);
      res.setHeader('Set-Cookie', desk.sessionCookie(cookie, id));
      send(res, 204);
      return false;
    }
    // Next's image optimizer (any path it takes, /_next/image*) fetches a local url such as /api/outputs/… through Next's
    // own handler, never through this gate, so it needs the session /api does.
    if (path === '/api' || path.startsWith('/api/') || path.startsWith('/_next/image')) {
      if (!cookieValues(req.headers.cookie, cookie).some(value => sessions.has(value))) {
        send(res, 401, { error: 'Sign in first.' });
        return false;
      }
    }
    return true;
  };
}

/** Takes the secrets out of a line before it is logged. */
const redact = secrets => line => secrets.filter(Boolean).reduce((text, secret) => text.split(secret).join('[redacted]'), line);

module.exports = { WORKSPACE, SESSION_COOKIE, MAX_LAUNCH, LaunchError, parseLaunch, readLine, cookieValues, createGate, redact };
