// server-choice.cjs: where Studio's models run, Settings → Server's choice (fornax-studio#338, fornax4j#1205 step 7), and
// Memory's Stop server and Start server. The app (Electron main) is the one owner of this state: every change is made here,
// one at a time, and sent to every window, which shows what it is sent and keeps nothing of its own.
//
// Shared, opt-in (fornax4j#1205 decision e): on the Fornax4j Server this user's apps share on this computer, which the
// backend joins, or starts when none runs (FORNAX_STUDIO_ENGINE=shared), and which goes on after Studio quits. Private: in
// Studio's own pool, in its backend, as before (FORNAX_STUDIO_ENGINE=studio), the default. It replaces Other apps' switch
// (fornax-studio#248), whose choice it keeps: on was a server other apps could use, so Shared; off, saved, was the
// person's own choice of Studio's own, so Private. The backend reads its engine once, when it starts, so a change takes
// effect by the app starting the backend again with the other one (`restart`, main.cjs's), at once, after the page has
// asked about anything that would be lost.
//
// Stop server and Start server are the backend's (fornax4j#1384): POST /api/server/stop puts its shared engine in
// join-only mode, so nothing Studio asks starts the server again, then stops the server; POST /api/server/start ends that
// and connects. The backend holds itself, and is the one source of whether the shared server is stopped (GET
// /api/placement's `stopped`, which each window reads afresh on every change): the app only asks it, with the launch's
// secret, and says what it answered. It keeps no copy of that state, which a late answer or a backend started again would
// leave wrong; it keeps only what it owns: the choice (its saved file), the engine it started the backend with, whether a
// change is under way, and what the last change said.
const fs = require('fs');
const path = require('path');

const FILE = 'server-choice.json';
/** Other apps' switch, from before: read only, for the choice it made, until a choice is saved here. */
const OLD_FILE = 'other-apps.json';
const ENGINE = 'FORNAX_STUDIO_ENGINE';
const COMMAND = 'FORNAX_STUDIO_SERVER_COMMAND';
const CHOICES = ['shared', 'private'];
/** What every window is sent, as the state changes. */
const CHANGED = 'studio:server-choice-changed';

const set = value => typeof value === 'string' && value.trim() !== '';
const readJson = file => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return undefined;
  }
};

/**
 * The choice saved, or the one Other apps' switch made before it (on: Shared; off: Private), or Private, the default,
 * when neither is saved or can be read.
 */
function savedChoice(dir) {
  const saved = readJson(path.join(dir, FILE))?.choice;
  if (CHOICES.includes(saved)) return saved;
  const old = readJson(path.join(dir, OLD_FILE))?.on;
  return old === true ? 'shared' : 'private';
}

/**
 * The engine a start runs, and who chose it: FORNAX_STUDIO_ENGINE when it is set (it wins, as FORNAX_STUDIO_BUDGET_GB
 * wins over the saved budget; `server` is a Fornax4j Server inside the backend, which only it chooses now); else
 * Studio's own while FORNAX_SERVER names a server elsewhere, which the backend won't join beside one; else the choice.
 */
function engineFor({ env, choice }) {
  if (set(env[ENGINE])) {
    const named = env[ENGINE].trim().toLowerCase();
    return { engine: named === 'server' || named === 'shared' ? named : 'studio', by: 'environment' };
  }
  if (set(env.FORNAX_SERVER)) return { engine: 'studio', by: 'fornax-server' };
  return { engine: choice === 'shared' ? 'shared' : 'studio', by: 'settings' };
}

/**
 * The environment the backend starts with. Chosen in Settings: Shared, with Studio's own launcher to start the server
 * where none is installed (`serverCommand`, when there is one); Private, Studio's own. Chosen otherwise: as it is.
 */
function backendEnv(base, { engine, by }, { serverCommand = null } = {}) {
  if (by !== 'settings') return base;
  if (engine === 'shared') return { ...base, [ENGINE]: 'shared', ...(serverCommand ? { [COMMAND]: serverCommand } : {}) };
  return { ...base, [ENGINE]: 'studio' };
}

/** Said when the backend has no stop route yet (fornax4j#1384 not in it): what to do, too (HIG §7: a refusal says what to do). */
const NO_STOP_ROUTE = 'this Studio’s backend is too old to stop it. A newer Fornax4j Studio can.';
/** Said when the backend has no start route: plainly, the 404 it answered. */
const NO_START_ROUTE = 'the backend has no route to start it (HTTP 404).';

/**
 * What Stop server says the backend did: its outcome, with the reason when it couldn't stop the server; or, when Studio
 * didn't hear how it ended, that it can't tell (the page's own read of the placement then shows whether it stopped).
 */
function stopWords({ outcome, pid, reason }) {
  if (outcome === 'stopped') return `Stopped the shared server${pid ? ` (pid ${pid})` : ''}.`;
  if (outcome === 'not_running') return 'The shared server wasn’t running.';
  if (outcome === UNHEARD) return `Studio couldn’t tell whether the shared server stopped: ${reason}`;
  if (outcome === MISSING) return `Couldn’t stop the shared server: ${reason}`;
  return `Couldn’t stop the shared server${because(reason)} It still runs; try Stop server again.`;
}

/** What Start server says the backend did, or that Studio can't tell. */
function startWords({ outcome, reason }) {
  if (outcome === 'started') return 'Started the shared server.';
  if (outcome === 'found') return 'The shared server was running already. Studio uses it again.';
  if (outcome === 'joined') return 'Studio joined the shared server again.';
  if (outcome === UNHEARD) return `Studio couldn’t tell whether the shared server started: ${reason}`;
  if (outcome === MISSING) return `Couldn’t start the shared server: ${reason}`;
  return `Couldn’t start the shared server${because(reason)} Try Start server again.`;
}

/**
 * A failure's reason as the end of its sentence, so what to do next can follow it: given a full stop when it ends with
 * none (inside a closing quote or bracket counts); a full stop alone when there is no reason.
 */
const because = reason => {
  const words = typeof reason === 'string' ? reason.trim() : '';
  if (!words) return '.';
  return /[.!?…]["'”’)\]]*$/.test(words) ? `: ${words}` : `: ${words}.`;
};

/** What is said once a switch has taken effect, or why it didn't. */
function switchedWords(engine, failed) {
  if (failed) return `Studio’s backend didn’t start again: ${failed} The Logs window has more.`;
  return engine === 'shared' ? 'Now using the shared server' : 'Now using Studio’s own server';
}

/** A route's outcome when Studio didn't hear how it ended: no answer, a timeout, an error, or an answer it doesn't know. */
const UNHEARD = 'unheard';
/** A route's outcome when the backend has none (a 404). */
const MISSING = 'missing';
/** A route's outcome when the backend refused the call before running it (a 403). */
const REFUSED = 'refused';

/**
 * One of the backend's routes, asked by `post` (main.cjs's: POST to the backend with the launch's secret, answering a
 * fetch Response), and its JSON answer when it is one of `outcomes`; else, as `{outcome, reason}`, why not: MISSING for a
 * 404, a backend without the route, which `missing` says; REFUSED for a 403, refused before the route ran, so nothing was
 * done; UNHEARD for a route that may have run without Studio hearing how.
 */
async function ask(post, route, outcomes, missing) {
  let res;
  try {
    res = await post(route);
  } catch (error) {
    return { outcome: UNHEARD, pid: null, reason: `the backend didn’t answer (${error?.message ?? String(error)}).` };
  }
  if (res.status === 404) return { outcome: MISSING, pid: null, reason: missing };
  const body = await res.json().catch(() => null);
  // Refused before the route ran (StudioServer's refusal: the call isn't Studio's own), so it did nothing.
  if (res.status === 403) return { outcome: REFUSED, pid: null, reason: body?.error ?? 'the backend refused the call (HTTP 403).' };
  if (!res.ok) return { outcome: UNHEARD, pid: null, reason: body?.error ?? `the backend answered HTTP ${res.status}.` };
  if (!outcomes.includes(body?.outcome)) return { outcome: UNHEARD, pid: null, reason: 'the backend’s answer wasn’t one Studio knows.' };
  return { outcome: body.outcome, pid: Number.isInteger(body.pid) ? body.pid : null, reason: typeof body.reason === 'string' ? body.reason : '' };
}

/**
 * The backend's routes the choice asks, each with the launch's secret (none in development) and a time limit, at the
 * backend `url()` names now: `post(route)` answers the fetch Response (Stop server and Start server may take a while).
 */
function backendRoutes({ url, secret = null, fetch = globalThis.fetch, postWaitMs = 120_000 }) {
  return {
    post: route => fetch(`${url()}${route}`, {
      method: 'POST',
      headers: secret ? { 'x-fornax-studio-secret': secret } : {},
      signal: AbortSignal.timeout(postWaitMs),
    }),
  };
}

/**
 * The choice, and the IPC Settings and Memory's Server area use, owned here.
 *
 * - `restart` starts the backend again with what is chosen now (main.cjs's; it rejects when that start fails, or can't be
 *   made). `post(route)` asks the backend a route, with the launch's secret. `windows()` are the windows on Studio's page,
 *   each sent the state as it changes.
 * - The state: `{choice, engine, by, busy, message}`: what is chosen; the engine the backend runs and who chose it;
 *   whether a change is under way, in either window; and what the last change said. `seq` counts changes, so a window
 *   keeps the newest, and reads the backend's placement again, which alone says whether the shared server is stopped.
 * - Each IPC answers that state, or null when refused (not Studio's page, not a choice). One change at a time: a second
 *   waits for the first, and the state is busy until every change asked is over.
 */
function serverChoice({ dir, env = process.env, ipcMain, fromStudio, restart, post, windows = () => [] }) {
  let choice = savedChoice(dir);
  let pending = 0;
  let message = '';
  let seq = 0;
  const current = () => engineFor({ env, choice });
  const state = () => ({ choice, ...current(), busy: pending > 0, message, seq });
  const changed = () => {
    seq += 1;
    const snapshot = state();
    let open = [];
    try {
      open = windows();
    } catch {
      // Windows that can't be listed now (one closing): they hear the next change, and the state is still answered.
    }
    for (const win of open) {
      try {
        win.webContents.send(CHANGED, snapshot);
      } catch {
        // A window closing as it is sent: the rest still are.
      }
    }
    return snapshot;
  };
  const say = words => {
    message = words;
    changed();
  };
  let queue = Promise.resolve();
  /** Runs `work` after every change before it, busy from now until the last one asked is over; answers the state then. */
  const inTurn = work => {
    pending += 1;
    changed();
    const next = queue.then(work).catch(error => say(`Something went wrong: ${error?.message ?? String(error)}`)).then(() => {
      pending -= 1;
      return changed();
    });
    queue = next;
    return next;
  };
  const sharedHere = () => {
    const { engine, by } = current();
    return engine === 'shared' && by === 'settings';
  };

  ipcMain.handle('studio:server-choice', event => (fromStudio(event) ? state() : null));

  ipcMain.handle('studio:server-choice-save', (event, chosen) => {
    if (!fromStudio(event) || !CHOICES.includes(chosen)) return null;
    return inTurn(async () => {
      if (chosen === choice) return;
      try {
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, FILE), JSON.stringify({ choice: chosen }));
      } catch {
        // Not kept, so the next start would take the old one: nothing changes.
        return say('The desktop app couldn’t save this choice, so nothing changed.');
      }
      choice = chosen;
      const { engine, by } = current();
      // The environment chooses the engine: saved for when it doesn't, and nothing started again.
      if (by === 'environment') return say('Saved, for when FORNAX_STUDIO_ENGINE is unset.');
      if (by === 'fornax-server') return say('Saved, for when FORNAX_SERVER is unset.');
      say(engine === 'shared' ? 'Switching to the shared server…' : 'Switching to Studio’s own server…');
      let failed = null;
      try {
        await restart();
      } catch (error) {
        failed = error?.message ?? String(error);
      }
      say(switchedWords(engine, failed));
    });
  });

  // Stop server: the backend holds itself off the shared server (join-only), then stops it. Asked twice, it answers
  // not_running; whether it is stopped is the backend's to say, in its placement.
  ipcMain.handle('studio:shared-stop', event => {
    if (!fromStudio(event)) return null;
    return inTurn(async () => {
      if (!sharedHere()) return;
      say('Stopping the shared server…');
      say(stopWords(await ask(post, '/api/server/stop', ['stopped', 'not_running', 'could_not_stop'], NO_STOP_ROUTE)));
    });
  });

  // Start server: the backend ends join-only, and joins the shared server, or starts it. Asked when not stopped, it
  // answers joined.
  ipcMain.handle('studio:shared-start', event => {
    if (!fromStudio(event)) return null;
    return inTurn(async () => {
      if (!sharedHere()) return;
      say('Starting the shared server…');
      say(startWords(await ask(post, '/api/server/start', ['started', 'found', 'joined', 'could_not_start'], NO_START_ROUTE)));
    });
  });

  return { current, state, backendEnv: (base, options = {}) => backendEnv(base, current(), options) };
}

module.exports = { serverChoice, backendRoutes, savedChoice, engineFor, backendEnv, stopWords, startWords, FILE, OLD_FILE, CHANGED, NO_STOP_ROUTE };
