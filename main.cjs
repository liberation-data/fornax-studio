// main.cjs: the desktop app. It starts Fornax's backend (fornax-studio-server, a JVM holding the models), then runs the
// studio's standalone Next.js server in Electron's own Node and opens a window on it. The page talks only to the Next.js
// server, which passes /api/* on to the backend, so the browser app works the same from npm start.
const { app, BrowserWindow, Menu, clipboard, dialog, ipcMain, nativeTheme, safeStorage, screen, shell, utilityProcess } = require('electron');
const { spawn, execFile } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { answers, waitForServer, backendCommand, keptFromKiln } = require('./server-start.cjs');
const { tokenStore, sendToken } = require('./hub-token.cjs');
const { ensureAppKey, serverKeyIpc } = require('./server-keys.cjs');
const fornaxCommand = require('./fornax-command.cjs');
const installRecord = require('./install-record.cjs');
const { installedByPackage } = require('./package-install.cjs');
const { appMenu } = require('./app-menu.cjs');
const { aboutFacts, WEBGL_RENDERER } = require('./about.cjs');
const { createLog, logWindow, redactor } = require('./log.cjs');
const { appTheme } = require('./app-theme.cjs');
const { serverChoice, backendRoutes } = require('./server-choice.cjs');
const { outside, keepOnPage } = require('./external-links.cjs');
const { guardPermissions } = require('./permissions.cjs');

const PORT = process.env.PORT ?? '5190';
const URL = `http://localhost:${PORT}`;
const BACKEND_PORT = process.env.FORNAX_STUDIO_PORT ?? '5191';
const BACKEND = `http://127.0.0.1:${BACKEND_PORT}`;
const isDev = process.env.ELECTRON_DEV === '1';
// A secret for this launch: the backend answers only requests that carry it (the studio's server adds it, and so does
// this process), so a web page in the user's browser can't drive the backend on 127.0.0.1.
// In development the studio's server runs on its own (npm run dev) and doesn't have it, so there is none.
const SECRET = isDev ? null : require('crypto').randomBytes(32).toString('hex');
// Asked each time: the backend moves ~/.kiln-studio, from before the rename, to ~/.fornax-studio when it starts, and keeps
// the old one only when it can't be moved (StudioServer.defaultHome).
const home = () => process.env.FORNAX_STUDIO_HOME ?? keptFromKiln(path.join(os.homedir(), '.fornax-studio'), path.join(os.homedir(), '.kiln-studio'));

// A log file, since a packaged app has no terminal to write to, and what the Logs window shows (log.cjs).
const logPath = path.join(os.tmpdir(), 'fornax-studio-electron.log');
const tokens = redactor([SECRET, process.env.FORNAX_STUDIO_SECRET, process.env.HF_TOKEN, process.env.HUGGING_FACE_HUB_TOKEN]);
const logs = createLog({
  file: logPath, redact: tokens.redact,
  echo: ({ level, source, text }) => (level === 'error' ? console.error : console.log)(`[${source}] ${text}`),
});

const words = args => args.map(a => (a instanceof Error ? a.stack ?? a.message : String(a))).join(' ').replace(/^\[Electron\] /, '');
const say = (level, args) => words(args).split(/\r?\n/).filter(line => line.trim()).forEach(line => logs.add(level, 'studio', line));
const log = (...args) => say('info', args);
const logError = (...args) => say('error', args);

log('==================== Electron Starting ====================');
log('App path:', app.getAppPath());
log('ELECTRON_DEV:', process.env.ELECTRON_DEV);
log('Log file:', logPath);

// The internal name stays "Fornax Studio" (it names the settings folder, as productName in package.json names the install
// folder and the app bundle), so installs and settings don't move; the name people read is "Fornax4j Studio".
app.setName('Fornax Studio');
const DISPLAY_NAME = 'Fornax4j Studio';
// Settings from before the rename live under Kiln Studio's name; keep using them until Fornax Studio has its own. Electron
// creates its own folder before this runs (for Crashpad), so a profile is told by its Local State file, not by the folder.
const hasProfile = dir => fs.existsSync(path.join(dir, 'Local State'));
app.setPath('userData', keptFromKiln(app.getPath('userData'), path.join(path.dirname(app.getPath('userData')), 'Kiln Studio'), hasProfile));

const ICON = path.join(__dirname, 'build', 'icon.png');

// For a test run on someone's own screen (scripts/electron-test.sh, where there's no Xvfb): open the window without
// taking focus, small, at the bottom right of the work area, and never bring it forward. Only an unpackaged build reads
// it, so an installed app always behaves as it should.
const BACKGROUND = !app.isPackaged && process.env.FORNAX_STUDIO_TEST_WINDOWS === 'background';
if (BACKGROUND) log('[Electron] Test windows open in the background (FORNAX_STUDIO_TEST_WINDOWS=background)');

// A second launch would find this one's servers on the ports and refuse to start; bring this one forward instead.
if (!app.requestSingleInstanceLock()) {
  log('[Electron] Already running; leaving it to that instance');
  app.exit(0);
}
app.on('second-instance', () => {
  const win = BrowserWindow.getAllWindows()[0];
  if (!win || BACKGROUND) return;
  if (win.isMinimized()) win.restore();
  win.focus();
});

let backendProcess = null;
let serverProcess = null;
// The backend address the studio's server was started with, which it keeps.
let serverSendsTo = null;
let serverReady = false;
let logView = null;

process.on('uncaughtException', error => logError('Uncaught exception:', error));
process.on('unhandledRejection', error => logError('Unhandled rejection:', error));

/** What the process writes, a line at a time, in the log. */
function listen(child, source) {
  for (const stream of [child.stdout, child.stderr]) {
    const lines = logs.stream(source);
    stream.on('data', lines.write);
    stream.on('end', lines.end);
  }
}

// How the backend is, for the Logs window to say before anything else: a failure's reason may have scrolled away.
let backend = { state: 'starting', reason: null };
let quitting = false;
function setBackend(state, reason = null) {
  backend = { state, reason: reason && tokens.redact(reason) };
  logView?.backendChanged();
}
// Where the app's requests for the backend go: nowhere once it has failed or stopped.
const NOWHERE = 'http://127.0.0.1:1';
const backendUrl = () => (['failed', 'stopped'].includes(backend.state) ? NOWHERE : BACKEND);

// What became of the key, for Settings: whether the server takes it, and the line the log has. Null before a start in
// server mode.
let appKeyKept = null;
/*
 * With FORNAX_STUDIO_ENGINE=server, the backend runs its models on a Fornax4j Server inside it (fornax4j#728), which
 * other apps on this computer may use with the key kept here (server-keys.cjs). The server reads its keys file only at
 * start, so it is written first. Studio starts whatever happens to the key: only other apps need it.
 */
function appKey() {
  try {
    const store = tokenStore({ dir: app.getPath('userData'), safeStorage, name: 'server-key.bin' });
    tokens.add(store.read());
    const { usable, says } = ensureAppKey({ home: home(), store });
    tokens.add(store.read());
    log('[Electron]', says);
    appKeyKept = { usable, says, store };
  } catch (error) {
    logError('[Electron] No key for other apps:', error.message);
    appKeyKept = { usable: false, says: `No key for other apps: ${error.message}`, store: null };
  }
}

/*
 * Fornax's backend: a JVM that loads the models onto the GPU. It is told this app's pid and exits with it, so a model
 * never stays loaded after the app has gone, even if the app is killed rather than quit.
 */
async function startBackend() {
  const health = `${BACKEND}/api/health`;
  if (await answers(health)) {
    // In development the backend may be running already (npm run server), so it can be restarted on its own.
    if (isDev) {
      log('[Electron] Dev mode - using the Fornax backend already at', BACKEND);
      return;
    }
    throw new Error(`Another server already answers at ${BACKEND}. Stop it, or set FORNAX_STUDIO_PORT to a free port.`);
  }
  // Quit while a restart waited (restartBackend): before-quit found no backend to stop, so none is started now.
  if (quitting) throw new Error('Studio is quitting.');
  const engine = sharing.current();
  if (engine.engine === 'server') appKey();
  const roots = appRoots();
  const serverCommand = engine.engine === 'shared' && engine.by === 'settings' ? sharedLauncher(roots) : null;
  const { command, args, env } = backendCommand({ env: sharing.backendEnv(process.env, { serverCommand }), roots, port: BACKEND_PORT, parentPid: process.pid, secret: SECRET });
  log('[Electron] Starting the Fornax backend:', command, args.join(' '), `(${engineWords(engine)})`);
  const child = spawn(command, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
  backendProcess = child;
  listen(child, 'backend');
  let exited = null;
  child.on('error', error => {
    exited = `The Fornax backend could not start (${command}): ${error.message}. Fornax needs Java 25: set JAVA_HOME or FORNAX_STUDIO_JAVA.`;
    // One that never ran never exits, so a restart must not wait for it to.
    if (child.pid === undefined && backendProcess === child) backendProcess = null;
  });
  child.on('exit', code => {
    exited = exited ?? `The Fornax backend exited with code ${code} before it answered at ${BACKEND}`;
    // One stopped to start it again (restartBackend) is no failure.
    logs.add(quitting || child.restarting ? 'info' : 'error', 'backend', `Process exited with code ${code}`);
    if (backendProcess === child) backendProcess = null;
    if (backend.state === 'running' && !child.restarting) setBackend('stopped', `The Fornax backend stopped (exit code ${code}) while the app was running.`);
  });
  return waitForServer(health, { stopped: () => exited });
}

/** The engine a start runs, in words for the log. */
function engineWords({ engine, by }) {
  const what = engine === 'shared' ? 'the shared server' : engine === 'server' ? 'a server inside the backend' : 'Studio\'s own models';
  return `${what}, chosen by ${by === 'settings' ? 'Settings' : by === 'environment' ? 'FORNAX_STUDIO_ENGINE' : 'FORNAX_SERVER'}`;
}

/*
 * The launcher the backend starts the shared server with where Fornax4j isn't installed (FORNAX_STUDIO_SERVER_COMMAND,
 * fornax4j#1205 step 6): fornax-cli's, as Install fornax command renders it, written to a file of the app's own, since
 * the backend takes a regular file, never a template. Null in a build without fornax-cli, or when it can't be written:
 * then only an installed Fornax4j starts the shared server, and the log says why.
 */
function sharedLauncher(roots) {
  const cli = fornaxCommand.bundledCli({ roots });
  if (!cli) return null;
  const file = path.join(app.getPath('userData'), 'shared-server', 'fornax');
  try {
    const content = fornaxCommand.launcherFor(cli);
    const kept = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
    if (kept !== content) fornaxCommand.writeLauncher(file, content);
    return file;
  } catch (error) {
    logError('[Electron] No launcher of Studio\'s own for the shared server, so only an installed Fornax4j can start it:', error.message);
    return null;
  }
}

/*
 * At each launch (fornax4j#1457): Studio's own launcher is rendered (sharedLauncher), whatever engine the backend runs, and
 * the account's install record names it, so fornax-api finds a launcher that matches where the app is now; and on macOS a
 * fornax command of Studio's that the app's move left pointing at where it was is written again, where that needs no
 * administrator, else the log says to install it again. The record and the command only from a packaged app: a
 * checkout's launcher points into the checkout, which no other app should start. None of it is needed to run, so a
 * failure is only logged.
 */
function keepInstallInStep() {
  const roots = appRoots();
  const cli = fornaxCommand.bundledCli({ roots });
  if (!cli) return;
  // An app run from somewhere that goes away when it quits (a Mac's disk image or translocated copy, an AppImage's
  // mount) points nothing there: not the record, nor the launcher an earlier launch's record names, nor the command. A
  // server another app started from there would outlive the mount it runs from.
  if (fornaxCommand.locationProblem({ platform: process.platform, resourcesPath: cli.root })) return;
  const launcher = sharedLauncher(roots);
  if (!app.isPackaged) return;
  const done = installRecord.accountRecord({ platform: process.platform, home: os.userInfo().homedir,
    packageManager: installedByPackage(), cli, launcher });
  if (done.result === 'failed') logError('[Electron] Could not write the install record', done.file, 'for other apps:', done.error.message);
  else if (done.result === 'theirs') log('[Electron] The install record', done.file, 'is another installer\'s; left as it is');
  else if (done.result === 'written') log('[Electron] Wrote the install record', done.file);
  if (process.platform !== 'darwin') return;
  let content;
  try { content = fornaxCommand.launcherFor(cli); } catch (error) { logError('[Electron] Could not render the fornax command:', error.message); return; }
  for (const { dir } of fornaxCommand.installTargets({ platform: process.platform, home: os.homedir() })) {
    const file = path.join(dir, 'fornax');
    const state = fornaxCommand.refreshLauncher(file, content);
    if (state === 'rewritten') log('[Electron] Wrote the fornax command at', file, 'again, for where the app is now');
    if (state === 'stale') log(`[Electron] The fornax command at ${file} is out of date (it points where Fornax4j Studio was): install it again from the menu (Install fornax command…)`);
  }
}

/*
 * Starts the backend again, with the engine chosen now (server-choice.cjs): Settings' Shared or Private. The one running
 * is stopped with SIGTERM, as at quit, which unloads Studio's own models, and waited for (forced after RESTART_WAIT_MS); the new one takes the same port and secret, so the studio's
 * server goes on passing requests to it, and gets the Hugging Face token again. Rejects with the reason when it doesn't
 * start, as the Logs window then says too. In development the backend is one the app didn't start, so it can't.
 */
const RESTART_WAIT_MS = 30_000;
async function restartBackend() {
  if (isDev) throw new Error('In development Studio uses a backend it didn\'t start, so this takes effect when the backend next starts.');
  if (quitting) throw new Error('Studio is quitting.');
  const old = backendProcess;
  setBackend('starting');
  if (old) {
    old.restarting = true;
    log('[Electron] Stopping the Fornax backend to start it again');
    const gone = new Promise(resolve => old.once('exit', resolve));
    old.kill('SIGTERM');
    const late = setTimeout(() => {
      logError('[Electron] The Fornax backend didn\'t stop in time; ending it');
      old.kill('SIGKILL');
    }, RESTART_WAIT_MS);
    await gone.finally(() => clearTimeout(late));
  }
  try {
    await startBackend();
    setBackend('running');
  } catch (error) {
    logError('[Electron] The backend failed to start again:', error.message);
    setBackend('failed', error.message);
    backendProcess?.kill('SIGTERM');
    throw error;
  }
  // A studio server started after a failed start sends requests nowhere, for as long as it runs: started again.
  if (serverSendsTo === NOWHERE) {
    log('[Electron] Starting the studio server again, to reach the backend');
    const gone = new Promise(resolve => serverProcess.once('exit', resolve));
    serverProcess.kill();
    await gone;
    await startServer();
  }
  hubTokens ??= tokenStore({ dir: app.getPath('userData'), safeStorage });
  const token = hubTokens.read();
  if (token) await sendToken(BACKEND, token, SECRET).catch(error => logError('[Electron] Could not give the backend the Hugging Face token:', error.message));
}

async function startServer() {
  // In development the Next.js dev server is already running.
  if (isDev) {
    log('[Electron] Dev mode - using the Next.js dev server at', URL);
    return waitForServer(URL);
  }

  const serverCwd = path.join(app.getAppPath(), '.next', 'standalone');
  const serverPath = path.join(serverCwd, 'server.js');
  log('[Electron] Starting the studio server:', serverPath);
  if (!fs.existsSync(serverPath)) throw new Error(`Server file not found at: ${serverPath}`);
  if (await answers(URL)) {
    throw new Error(`Another server already answers at ${URL}. Stop it (npm run dev, say), or set PORT to a free port.`);
  }

  serverSendsTo = backendUrl();
  // Electron's utilityProcess runs it in Electron's own Node, so no separate Node is needed.
  serverProcess = utilityProcess.fork(serverPath, [], {
    cwd: serverCwd,
    env: { ...process.env, PORT, HOSTNAME: 'localhost', FORNAX_STUDIO_SERVER: serverSendsTo, ...(SECRET ? { FORNAX_STUDIO_SECRET: SECRET } : {}) },
    stdio: 'pipe',
  });
  listen(serverProcess, 'server');
  let exited = null;
  serverProcess.on('exit', code => {
    exited = `The studio server exited with code ${code} before it answered at ${URL}`;
    logs.add(quitting ? 'info' : 'error', 'server', `Process exited with code ${code}`);
  });

  return waitForServer(URL, { stopped: () => exited });
}

function createWindow() {
  log('[Electron] Creating window');

  const win = new BrowserWindow({
    show: false,
    // Until the page sets its own: Electron's default is app.name, the internal name.
    title: DISPLAY_NAME,
    icon: ICON,
    backgroundColor: theme.background(),
    webPreferences: { contextIsolation: true, sandbox: true, preload: path.join(__dirname, 'preload.cjs') },
  });

  // Only the studio's own server; in dev, eval too, for Next.js hot reload. Images and songs come from it as well.
  win.webContents.session.webRequest.onHeadersReceived((details, callback) => {
    const scriptSrc = isDev ? "'self' 'unsafe-inline' 'unsafe-eval'" : "'self' 'unsafe-inline'";
    const csp = [
      `default-src 'self'`,
      `script-src ${scriptSrc}`,
      `style-src 'self' 'unsafe-inline'`,
      `img-src 'self' data: blob:`,
      `media-src 'self' blob:`,
      `connect-src 'self' ws://localhost:${PORT}`,
      `font-src 'self' data:`,
    ].join('; ');
    callback({ responseHeaders: { ...details.responseHeaders, 'Content-Security-Policy': [csp] } });
  });

  // The clipboard write and full screen, for Studio's own page only; every other permission is refused (permissions.cjs).
  guardPermissions(win.webContents.session, URL);

  menuBar.watch(win.webContents);

  // Links open in the system's browser, web and mail only and never an address on this computer, and never navigate this
  // window off Studio's page.
  keepOnPage(win.webContents, URL, openLink);

  if (BACKGROUND) {
    const area = screen.getPrimaryDisplay().workArea;
    const width = Math.min(1000, area.width), height = Math.min(700, area.height);
    win.setBounds({ x: area.x + area.width - width, y: area.y + area.height - height, width, height });
    win.showInactive();
  } else {
    win.maximize();
    win.show();
  }
  logView.watch(win.webContents);
  // FORNAX_STUDIO_OPEN=chat,models opens those windows at start (the page reads ?open=).
  const open = backend.state === 'failed' ? 'logs' : process.env.FORNAX_STUDIO_OPEN;
  const start = open ? `${URL}/?open=${encodeURIComponent(open)}` : URL;
  log('[Electron] Loading URL:', start);
  win.loadURL(start);

  win.webContents.on('did-fail-load', (e, code, desc, url) => {
    logError('[Electron] did-fail-load:', JSON.stringify({ code, desc, url }));
  });
  if (process.env.ELECTRON_DEVTOOLS === '1') {
    win.webContents.openDevTools({ mode: 'detach' });
  }
  // For a screenshot of the app as it runs: FORNAX_STUDIO_CAPTURE=<file.png> saves the window once the page has settled.
  if (process.env.FORNAX_STUDIO_CAPTURE) {
    win.webContents.once('did-finish-load', () => setTimeout(async () => {
      const image = await win.webContents.capturePage();
      fs.writeFileSync(process.env.FORNAX_STUDIO_CAPTURE, image.toPNG());
      log('[Electron] Captured the window to', process.env.FORNAX_STUDIO_CAPTURE);
      if (process.env.FORNAX_STUDIO_CAPTURE_QUIT === '1') app.quit();
    }, Number(process.env.FORNAX_STUDIO_CAPTURE_DELAY ?? 4000)));
  }
}

/*
 * The fornax command: "Install fornax command…" writes fornax-cli's launcher, rendered with this app's Java, jars and
 * natives, into a folder on PATH (fornax-command.cjs has the rendering and the checks). Linux: ~/.local/bin. macOS:
 * /usr/local/bin, with an administrator's password when it isn't writable, or ~/.local/bin. Windows: TODO, there is no
 * Windows build yet (see installTargets).
 */
function appRoots() {
  return [process.resourcesPath, app.getAppPath()].filter(Boolean);
}

function cliItems() {
  const cli = fornaxCommand.bundledCli({ roots: appRoots() });
  if (fornaxCommand.installTargets({ platform: process.platform, home: os.homedir() }).length === 0) return [];
  const missing = 'This build of Fornax4j Studio has no fornax command: it was built from a Fornax without fornax-cli.';
  return [
    {
      label: cli ? 'Install fornax command…' : 'Install fornax command… (not in this build)',
      enabled: Boolean(cli), toolTip: cli ? 'Put the fornax command on your PATH, so a terminal can run fornax' : missing,
      click: () => installFornax(cli).catch(error => commandError('install', error)),
    },
    {
      label: 'Uninstall fornax command',
      click: () => uninstallFornax().catch(error => commandError('uninstall', error)),
    },
  ];
}

function commandError(what, error) {
  logError(`[Electron] Could not ${what} the fornax command:`, error);
  dialog.showMessageBox({ type: 'error', message: `Fornax4j Studio could not ${what} the fornax command`, detail: error.message });
}

/** Runs the sh command as an administrator, after macOS asks for the password. Resolves false when cancelled. */
function runAsAdmin(command) {
  return new Promise((resolve, reject) => {
    execFile('osascript', ['-e', fornaxCommand.adminScript(command)], (error, stdout, stderr) => {
      if (!error) return resolve(true);
      if (/-128/.test(stderr)) return resolve(false);  // the user cancelled the password prompt
      reject(new Error(stderr.trim() || error.message));
    });
  });
}

const tilde = p => (p.startsWith(os.homedir() + path.sep) ? `~${p.slice(os.homedir().length)}` : p);

async function installFornax(cli) {
  const problem = fornaxCommand.locationProblem({ platform: process.platform, resourcesPath: cli.root });
  if (problem) {
    await dialog.showMessageBox({ type: 'warning', message: 'The fornax command can\'t be installed from here', detail: problem });
    return;
  }
  const targets = fornaxCommand.installTargets({ platform: process.platform, home: os.homedir() });
  let target = targets[0];
  if (targets.length > 1) {
    const { response } = await dialog.showMessageBox({
      type: 'question', message: 'Where should the fornax command go?',
      detail: `${targets[0].dir} is on every terminal's PATH, and may ask for an administrator's password.\n${tilde(targets[1].dir)} is just for you, and needs no password, but may need adding to your PATH.`,
      buttons: targets.map(t => tilde(t.dir)).concat('Cancel'), defaultId: 0, cancelId: targets.length,
    });
    if (response === targets.length) return;
    target = targets[response];
  }
  const file = path.join(target.dir, 'fornax');
  if (fornaxCommand.launcherState(file) === 'other') {
    const { response } = await dialog.showMessageBox({
      type: 'warning', message: `There is already a fornax command at ${tilde(file)}`,
      detail: 'Fornax4j Studio didn\'t install it. Replace it with Fornax4j Studio\'s?',
      buttons: ['Replace', 'Cancel'], defaultId: 1, cancelId: 1,
    });
    if (response !== 0) return;
  }
  const content = fornaxCommand.launcherFor(cli);
  try {
    fornaxCommand.writeLauncher(file, content);
  } catch (error) {
    if (!target.admin || !['EACCES', 'EPERM'].includes(error.code)) throw error;
    // /usr/local/bin is root's: write the launcher to a temporary file, then copy it there as an administrator.
    const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'fornax-studio-')), 'fornax');
    fs.writeFileSync(tmp, content, { mode: 0o755 });
    const done = await runAsAdmin(fornaxCommand.adminInstallCommand({ tmp, dir: target.dir, file }))
      .finally(() => fs.rmSync(path.dirname(tmp), { recursive: true, force: true }));
    if (!done) return;
  }
  log('[Electron] Installed the fornax command at', file);
  const onPath = fornaxCommand.onPath(target.dir, await fornaxCommand.terminalPath());
  const pathNote = onPath ? '' : `\n\n${tilde(target.dir)} isn't on your PATH yet. Add this line to your shell's profile (~/.bashrc, ~/.zshrc), then open a new terminal:\n\n    export PATH="$HOME/.local/bin:$PATH"`;
  await dialog.showMessageBox({
    type: 'info', message: 'The fornax command is installed',
    detail: `${tilde(file)} runs on Fornax4j Studio's own Java, from ${cli.root}. If you move Fornax4j Studio, install the command again.\n\nTry, in a new terminal:\n\n    fornax list${pathNote}`,
  });
}

async function uninstallFornax() {
  const targets = fornaxCommand.installTargets({ platform: process.platform, home: os.homedir() });
  const removed = [];
  const left = [];
  for (const target of targets) {
    const file = path.join(target.dir, 'fornax');
    const state = fornaxCommand.launcherState(file);
    if (state === 'other') left.push(file);
    if (state !== 'studio') continue;
    try {
      fornaxCommand.removeLauncher(file);
    } catch (error) {
      if (!target.admin || !['EACCES', 'EPERM'].includes(error.code)) throw error;
      if (!(await runAsAdmin(`rm -f ${fornaxCommand.shellQuote(file)}`))) return;
    }
    log('[Electron] Removed the fornax command at', file);
    removed.push(file);
  }
  const others = left.length ? `\n\nLeft ${left.map(tilde).join(' and ')} alone: Fornax4j Studio didn't install it.` : '';
  await dialog.showMessageBox({
    type: 'info',
    message: removed.length ? 'The fornax command is uninstalled' : 'Fornax4j Studio hasn\'t installed a fornax command',
    detail: (removed.length ? `Removed ${removed.map(tilde).join(' and ')}.` : `There is no fornax command of Fornax4j Studio's in ${targets.map(t => tilde(t.dir)).join(' or ')}.`) + others,
  });
}

// Shows an image or song the studio made in the file manager: only a file in the studio's outputs, only from its page.
ipcMain.on('studio:show-file', (event, file) => {
  if (!event.senderFrame?.url.startsWith(URL) || typeof file !== 'string') return;
  const outputs = path.join(home(), 'outputs') + path.sep;
  const resolved = path.resolve(file);
  if (resolved.startsWith(outputs) && fs.existsSync(resolved)) shell.showItemInFolder(resolved);
});

// Every link that leaves Studio, from the page or the Help menu, is checked and opened here (external-links.cjs).
const openLink = outside(url => shell.openExternal(url), { logError });

// The Hugging Face token for gated models: kept by the OS keychain, given to the backend, never to the page, which only
// learns whether one is set. Only the studio's own page may ask.
let hubTokens = null;
// With the slash, so http://localhost:51900 (another server) doesn't pass for the studio's own page.
const fromStudio = event => event.senderFrame?.url.startsWith(`${URL}/`);

// The one menu bar: the app's commands, with the page's menus among them (app-menu.cjs).
const menuBar = appMenu({
  Menu, ipcMain, fromStudio, platform: process.platform, name: DISPLAY_NAME, commands: cliItems,
  showLog: () => shell.showItemInFolder(logPath), openLink,
});

// The Logs window.
logView = logWindow({ ipcMain, fromStudio, log: logs, backend: () => backend, openPath: file => shell.openPath(file) });

// The theme the page chose: the window's own colours (title bar, menus), and the next start's background before the page is there.
const theme = appTheme({ dir: app.getPath('userData'), nativeTheme, ipcMain, fromStudio, windows: () => BrowserWindow.getAllWindows() });

ipcMain.handle('studio:about', event => (fromStudio(event) ? aboutFacts({
  app: { version: app.getVersion(), packaged: app.isPackaged }, versions: process.versions,
  system: `${process.platform === 'darwin' ? `macOS ${process.getSystemVersion()}` : `${os.type()} ${os.release()}`} ${os.arch()}`,
  gpuInfo: () => app.getGPUInfo('complete'),
  // In a world of its own, so the page's scripts neither see nor change it.
  webglRenderer: () => event.sender.executeJavaScriptInIsolatedWorld(1001, [{ code: WEBGL_RENDERER }]),
  backend: backendUrl(), secret: SECRET,
  // The home can name another folder than the account's: a path in either is shortened.
  homes: [os.homedir(), os.userInfo().homedir], logPath, outputs: path.join(home(), 'outputs'),
}) : null));

ipcMain.handle('studio:hub-token', event => {
  if (!fromStudio(event) || !hubTokens) return null;
  return { set: hubTokens.read() != null, usable: hubTokens.usable() };
});
ipcMain.handle('studio:hub-token-save', async (event, token) => {
  if (!fromStudio(event) || !hubTokens || (token != null && typeof token !== 'string')) return null;
  tokens.add(token);
  const set = hubTokens.save(token);
  await sendToken(backendUrl(), set ? hubTokens.read() : null, SECRET);
  return { set, usable: hubTokens.usable() };
});

/*
 * Settings → Server's choice (fornax-studio#338): Shared or Private, which starts the backend again with the other engine
 * at once; and Memory's Stop server and Start server, which the backend does (fornax4j#1384), asked here with the launch's
 * secret. This process owns that state and sends it to every window on Studio's page (server-choice.cjs).
 */
// The backend's routes, with the launch's secret: Stop and Start. Whether the shared server is stopped is the backend's
// alone, which each window reads in its placement.
const backendRoute = backendRoutes({ url: backendUrl, secret: SECRET });
const studioWindows = () => BrowserWindow.getAllWindows().filter(win => !win.isDestroyed() && win.webContents.getURL().startsWith(`${URL}/`));
const sharing = serverChoice({ dir: app.getPath('userData'), ipcMain, fromStudio, restart: restartBackend, post: backendRoute.post, windows: studioWindows });

// The key other apps use, for Settings: the page learns whether there is one and can copy it, never read it.
serverKeyIpc({ ipcMain, fromStudio, clipboard, kept: () => appKeyKept });

app.whenReady().then(async () => {
  log('[Electron] App ready');
  try { keepInstallInStep(); } catch (error) { logError('[Electron] Could not keep the install record in step:', error.message); }
  try {
    // Without its backend the app can do nothing, but can say why: the Logs window opens, with the reason.
    await startBackend().then(() => setBackend('running'), error => {
      logError('[Electron] The backend failed to start:', error.message);
      setBackend('failed', error.message);
      backendProcess?.kill('SIGTERM');
    });
    const store = tokenStore({ dir: app.getPath('userData'), safeStorage });
    const token = store.read();
    tokens.add(token);
    if (backend.state !== 'failed') hubTokens = store;
    if (token && hubTokens) await sendToken(BACKEND, token, SECRET).catch(error => logError('[Electron] Could not give the backend the Hugging Face token:', error.message));
    await startServer();
  } catch (error) {
    logError('[Electron] Failed to start:', error);
    // A test run's box would come up on the screen and take focus; the log has the reason.
    if (!BACKGROUND) dialog.showErrorBox('Fornax4j Studio could not start', `${error.message}\n\nThe log is at ${logPath}.`);
    app.quit();
    return;
  }
  serverReady = true;
  if (process.platform === 'darwin' && !app.isPackaged && fs.existsSync(ICON)) app.dock.setIcon(ICON);
  menuBar.set();
  createWindow();
});

app.on('will-quit', () => logs.flush());
process.on('exit', () => logs.flush());

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (serverReady && BrowserWindow.getAllWindows().length === 0) createWindow();
});

app.on('before-quit', () => {
  quitting = true;
  if (serverProcess) {
    log('[Electron] Stopping the studio server');
    serverProcess.kill();
  }
  if (backendProcess) {
    // SIGTERM: the backend's shutdown hook unloads every model first.
    log('[Electron] Stopping the Fornax backend');
    backendProcess.kill('SIGTERM');
  }
  log('[Electron] App quitting');
  logs.flush();
});
