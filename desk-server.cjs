// desk-server.cjs: Studio hosted in a Desk host. The host runs it with its own Node, from Studio's
// .next/standalone (the build copies it there), and writes one line of JSON on stdin: the secret for this launch, the port
// to listen on, the host's Fornax4j server and its key (or the shared server, or null), a private data folder, and
// optionally the host's own Java.
// stdin then stays open as the lease: when it closes, the host has gone, and so does Studio.
//
// It starts Studio's Java backend (fornax-studio-server) as its child, placed on the host's Fornax4j server (or the shared
// one) with FORNAX_LOCAL=off, so hosted Studio never loads a model in a JVM of its own: it needs neither server/native nor
// server/fornax-cli, which package.json's deskHost.unhosted lets the host leave out. It runs on the launch's `java` when
// there is one, else on Studio's server/jre, which the host may leave out only when it gives a Java that meets
// deskHost.hostJava (its feature version and modules). Then it serves Next's handler on
// 127.0.0.1 behind hosted-server.cjs's gate. Nothing secret is logged, put on a command line or given to the page: the
// launch's secret stays in this process, and the Fornax key goes only to the child, by its environment.
'use strict';

const crypto = require('node:crypto');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');
const readline = require('node:readline');
const { spawn } = require('node:child_process');
const { LaunchError, parseLaunch, readLine, createGate, redact } = require('./hosted-server.cjs');
const { backendCommand, waitForServer, LOCALE_VARS } = require('./server-start.cjs');

/** How long the backend may take to answer before Studio listens anyway, and its page says what is wrong. */
const BACKEND_WAIT_MS = 25_000;
/** How long the backend has to stop before it is killed. The host waits 4 s after closing stdin. */
const STOP_MS = 3_000;

let say = line => process.stdout.write(`[desk-server] ${line}\n`);

/** A free port on loopback for the backend, which only this process talks to. */
const freePort = () => new Promise((resolve, reject) => {
  const probe = net.createServer();
  probe.unref();
  probe.on('error', reject);
  probe.listen(0, '127.0.0.1', () => {
    const { port } = probe.address();
    probe.close(() => resolve(port));
  });
});

/**
 * The backend's environment, built here rather than passed on: the host's is minimal and holds nothing of Studio's. The
 * backend is placed on the host's server (provided: Settings can't change it), or on the server this user's apps share
 * (FORNAX_STUDIO_ENGINE=shared, with the host's launcher as FORNAX_STUDIO_SERVER_COMMAND when it gives one), never local;
 * with no server it says it is not connected. The host's locale passes on, for the JVM's path encoding: backendCommand
 * gives it C.UTF-8 when that locale isn't UTF-8 (#347).
 */
function backendEnv(launch, base = process.env) {
  return {
    PATH: base.PATH ?? '',
    HOME: base.HOME ?? launch.dataDir,
    ...Object.fromEntries(LOCALE_VARS.filter(name => base[name]).map(name => [name, base[name]])),
    FORNAX_STUDIO_HOME: launch.dataDir,
    FORNAX_LOCAL: 'off',
    ...(launch.fornax?.engine === 'shared'
      // The server this user's apps share, joined or started by the backend, which says itself that it was provided: no
      // FORNAX_SERVER and no key, which the backend refuses beside it.
      ? { FORNAX_STUDIO_ENGINE: 'shared', ...(launch.fornax.serverCommand ? { FORNAX_STUDIO_SERVER_COMMAND: launch.fornax.serverCommand } : {}) }
      : launch.fornax ? { FORNAX_SERVER: launch.fornax.origin, FORNAX_API_KEY: launch.fornax.key, FORNAX_STUDIO_PLACEMENT: 'provided' } : {}),
    // The host's Java, when it gives one: server-start.cjs runs it in place of Studio's server/jre.
    ...(launch.java ? { FORNAX_STUDIO_JAVA: launch.java } : {}),
    // For a development build only, where the jar isn't beside the app.
    ...(base.FORNAX_STUDIO_JAR ? { FORNAX_STUDIO_JAR: base.FORNAX_STUDIO_JAR } : {}),
  };
}

async function main() {
  let launch;
  try {
    launch = parseLaunch(await readLine(process.stdin));
  } catch (error) {
    say(error instanceof LaunchError ? error.message : `Could not read the launch message: ${error.message}`);
    process.exit(2);
  }
  // The secret between Next's proxy and the backend, new each launch, as the desktop app makes one.
  const proxySecret = crypto.randomBytes(32).toString('base64url');
  const clean = redact([launch.secret, launch.fornax?.key, proxySecret]);
  say = line => process.stdout.write(`[desk-server] ${clean(line)}\n`);

  // The lease is watched from here, before anything starts: stdin may close while the backend or Next is still starting,
  // and readLine left stdin flowing, so an 'end' with no listener yet would be missed and Studio would outlive the host.
  let server = null;
  let backend = null;
  let stopping = false;
  const stop = why => {
    if (stopping) return;
    stopping = true;
    say(`stopping: ${why}`);
    server?.close();
    if (backend && backend.exitCode === null && backend.signalCode === null) {
      backend.kill('SIGTERM');
      setTimeout(() => backend.kill('SIGKILL'), STOP_MS).unref();
      backend.on('exit', () => process.exit(0));
    } else process.exit(0);
    setTimeout(() => process.exit(0), STOP_MS + 500).unref();
  };
  process.stdin.on('end', () => stop('the host closed stdin'));
  process.stdin.on('close', () => stop('the host closed stdin'));
  process.stdin.resume();
  process.on('SIGTERM', () => stop('SIGTERM'));
  process.on('SIGINT', () => stop('SIGINT'));
  // However this process ends (a failure while starting, too), the backend goes with it.
  process.on('exit', () => {
    if (backend && backend.exitCode === null && backend.signalCode === null) backend.kill('SIGKILL');
  });

  // The backend, placed on the host's Fornax4j server.
  const backendPort = await freePort();
  const roots = [path.resolve(__dirname, '..', '..', '..'), path.resolve(__dirname, '..', '..')];
  const { command, args, env } = backendCommand({ env: backendEnv(launch), roots, port: backendPort, parentPid: process.pid, secret: proxySecret });
  const placed = launch.fornax?.engine === 'shared' ? ', placed on the shared Fornax4j server'
    : launch.fornax ? `, placed on ${launch.fornax.origin}` : ', not connected to Fornax4j';
  say(`starting the backend on 127.0.0.1:${backendPort}${placed}`);
  backend = spawn(command, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let exited = null;
  // Before Studio listens, waitForServer reports an exit; after, the exit handler does.
  let listening = false;
  // By line, so a secret split across two chunks is still taken out.
  for (const [stream, to] of [[backend.stdout, process.stdout], [backend.stderr, process.stderr]]) {
    readline.createInterface({ input: stream, crlfDelay: Infinity }).on('line', line => to.write(`${clean(line)}\n`));
  }
  backend.on('error', error => { exited = `The backend could not start (${command}): ${error.message}`; });
  backend.on('exit', code => {
    exited = exited ?? `The backend exited with code ${code}`;
    if (listening) say(exited);
  });

  // Next's handler, from the standalone build, with the backend to proxy to.
  process.env.NODE_ENV = 'production';
  process.env.FORNAX_STUDIO_SERVER = `http://127.0.0.1:${backendPort}`;
  process.env.FORNAX_STUDIO_SECRET = proxySecret;
  process.chdir(__dirname);
  const conf = require('./.next/required-server-files.json').config;
  process.env.__NEXT_PRIVATE_STANDALONE_CONFIG = JSON.stringify(conf);
  const next = require('next');
  const app = next({ dev: false, dir: __dirname, conf, hostname: '127.0.0.1', port: launch.port, customServer: true });
  const [, ready] = await Promise.all([app.prepare(), waitForServer(`http://127.0.0.1:${backendPort}/api/health`, { timeoutMs: BACKEND_WAIT_MS, stopped: () => exited }).then(() => true, error => (say(error.message), false))]);
  if (stopping) return;
  const handle = app.getRequestHandler();

  // An ES module: imported, so no Node with require(esm) is needed.
  const desk = await import('@liberation-data/desk/backend');
  const gate = createGate({ desk, secret: launch.secret, origin: launch.origin, log: say });
  // Large headers, so Studio's own checks answer what Node's parser would otherwise refuse unanswered.
  server = http.createServer({ maxHeaderSize: 64 * 1024 }, (req, res) => {
    gate(req, res).then(go => (go ? handle(req, res) : undefined), error => {
      say(`a request failed: ${error.message}`);
      if (!res.headersSent) res.statusCode = 500;
      res.end();
    });
  });
  // Next serves no WebSocket in production; nothing else may upgrade.
  server.on('upgrade', (req, socket) => socket.destroy());
  server.listen(launch.port, '127.0.0.1', () => (listening = true) && say(`listening on ${launch.origin}${ready ? '' : ' (the backend is not answering)'}`));
}

if (require.main === module) main().catch(error => { say(`could not start: ${error.message}`); process.exit(1); });

module.exports = { backendEnv };
