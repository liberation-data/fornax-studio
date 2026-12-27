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
// and connects. The backend holds itself, so the app only asks it, with the launch's secret, and says what it answered.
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

/** Said when the backend has no stop route yet (fornax4j#1384 not in it). */
const NO_STOP_ROUTE = 'This Studio’s backend can’t stop the shared server yet.';
/** Said when the backend has no start route: plainly, the 404 it answered. */
const NO_START_ROUTE = 'the backend has no route to start it (HTTP 404).';

/** What Stop server says the backend did: its outcome, with the reason when it couldn't stop the server. */
function stopWords({ outcome, pid, reason }) {
  if (outcome === 'stopped') return `Stopped the shared server${pid ? ` (pid ${pid})` : ''}.`;
  if (outcome === 'not_running') return 'The shared server wasn’t running.';
  return `Couldn’t stop the shared server: ${reason}`;
}

/** What Start server says the backend did. */
function startWords({ outcome, reason }) {
  if (outcome === 'started') return 'Started the shared server.';
  if (outcome === 'found') return 'The shared server was running already. Studio uses it again.';
  if (outcome === 'joined') return 'Studio joined the shared server again.';
  return `Couldn’t start the shared server: ${reason}`;
}

/** What is said once a switch has taken effect, or why it didn't. */
function switchedWords(engine, failed) {
  if (failed) return `Studio’s backend didn’t start again: ${failed} The Logs window has more.`;
  return engine === 'shared' ? 'Now using the shared server' : 'Now using Studio’s own server';
}

/**
 * One of the backend's routes, asked by `post` (main.cjs's: POST to the backend with the launch's secret, answering a
 * fetch Response), and its JSON answer when it is one of `outcomes`; else, as `{outcome: fallback, reason}`, why not.
 * A 404 is a backend without the route, which `missing` says. `unsure` marks a route that may have run without Studio
 * hearing how (no answer, a timeout, an error, an answer Studio doesn't know), so the caller asks the backend after.
 */
async function ask(post, route, outcomes, fallback, missing) {
  let res;
  try {
    res = await post(route);
  } catch (error) {
    return { outcome: fallback, pid: null, reason: `the backend didn’t answer (${error?.message ?? String(error)}).`, unsure: true };
  }
  if (res.status === 404) return { outcome: fallback, pid: null, reason: missing };
  const body = await res.json().catch(() => null);
  if (!res.ok) return { outcome: fallback, pid: null, reason: body?.error ?? `the backend answered HTTP ${res.status}.`, unsure: true };
  if (!outcomes.includes(body?.outcome)) return { outcome: fallback, pid: null, reason: 'the backend’s answer wasn’t one Studio knows.', unsure: true };
  return { outcome: body.outcome, pid: Number.isInteger(body.pid) ? body.pid : null, reason: typeof body.reason === 'string' ? body.reason : '' };
}

/**
 * The backend's routes the choice asks, each with the launch's secret (none in development) and a time limit, at the
 * backend `url()` names now: `post(route)` answers the fetch Response (Stop server and Start server may take a while);
 * `held()`, GET /api/placement's `stopped`, whether the backend holds off the shared server now: true or false only as
 * it says so, else null (any status but 200, a body that isn't JSON, no `stopped`, or one that isn't true or false).
 */
function backendRoutes({ url, secret = null, fetch = globalThis.fetch, postWaitMs = 120_000, readWaitMs = 5000 }) {
  const call = (route, method, ms) => fetch(`${url()}${route}`, {
    method,
    headers: secret ? { 'x-fornax-studio-secret': secret } : {},
    signal: AbortSignal.timeout(ms),
  });
  return {
    post: route => call(route, 'POST', postWaitMs),
    held: async () => {
      const res = await call('/api/placement', 'GET', readWaitMs);
      if (!res.ok) return null;
      const stopped = (await res.json().catch(() => null))?.stopped;
      return typeof stopped === 'boolean' ? stopped : null;
    },
  };
}

/**
 * The choice, the shared server's state, and the IPC Settings and Memory's Server area use, owned here.
 *
 * - `restart` starts the backend again with what is chosen now (main.cjs's; it rejects when that start fails, or can't be
 *   made). `post(route)` asks the backend a route, with the launch's secret. `held()` reads whether the backend holds off
 *   the shared server now (GET /api/placement's `stopped`), or null when it can't say: asked when Stop server or Start
 *   server ended without Studio hearing how, so `stopped` is the backend's. `windows()` are the windows on Studio's page,
 *   each sent the state as it changes.
 * - The state: `{choice, engine, by, stopped, busy, message}`: what is chosen; the engine the backend runs and who chose
 *   it; whether the shared server is stopped (Stop server put the backend in join-only mode); whether a change is under
 *   way, in either window; and what the last change said. `seq` counts changes, so a window keeps the newest.
 * - Each IPC answers that state, or null when refused (not Studio's page, not a choice). One change at a time: a second
 *   waits for the first, and the state is busy until every change asked is over.
 */
function serverChoice({ dir, env = process.env, ipcMain, fromStudio, restart, post, held = async () => null, windows = () => [] }) {
  let choice = savedChoice(dir);
  let stopped = false;
  let pending = 0;
  let message = '';
  let seq = 0;
  const current = () => engineFor({ env, choice });
  const state = () => ({ choice, ...current(), stopped, busy: pending > 0, message, seq });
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
  /** Whether the backend holds off the shared server, by its own word; null when it can't say. */
  const heldNow = () => Promise.resolve().then(held).then(h => (typeof h === 'boolean' ? h : null), () => null);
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
      // A backend started again starts out of join-only mode, and Private leaves the shared server as it is.
      stopped = false;
      say(switchedWords(engine, failed));
    });
  });

  // Stop server: the backend holds itself off the shared server (join-only), then stops it.
  ipcMain.handle('studio:shared-stop', event => {
    if (!fromStudio(event)) return null;
    return inTurn(async () => {
      if (!sharedHere() || stopped) return;
      say('Stopping the shared server…');
      const result = await ask(post, '/api/server/stop', ['stopped', 'not_running', 'could_not_stop'], 'could_not_stop', NO_STOP_ROUTE);
      // Not heard how it went (a timeout, say): the backend may have held off, and stopped it, all the same.
      if (result.unsure && (await heldNow()) === true) {
        stopped = true;
        return say(`The shared server is stopped, though Studio didn’t hear the backend’s answer: ${result.reason}`);
      }
      // Gone, the backend stays join-only; one it couldn't stop still runs, and the backend left join-only for it.
      stopped = result.outcome !== 'could_not_stop';
      say(stopWords(result));
    });
  });

  // Start server: the backend ends join-only, and joins the shared server, or starts it.
  ipcMain.handle('studio:shared-start', event => {
    if (!fromStudio(event)) return null;
    return inTurn(async () => {
      if (!sharedHere() || !stopped) return;
      say('Starting the shared server…');
      const result = await ask(post, '/api/server/start', ['started', 'found', 'joined', 'could_not_start'], null, NO_START_ROUTE);
      if (result.outcome === null) {
        // Not heard how it went: the backend may have left join-only all the same, which it says, so the next request
        // joins the server, or starts it. Else it is as it was, join-only.
        if (result.unsure && (await heldNow()) === false) {
          stopped = false;
          return say(`Studio didn’t hear whether the shared server started (${result.reason.replace(/\.$/, '')}). Studio’s next request joins it, or starts it.`);
        }
        return say(`Couldn’t start the shared server: ${result.reason}`);
      }
      // The backend left join-only, whether or not it could start the server: the next request tries again.
      stopped = false;
      say(startWords(result));
    });
  });

  return { current, state, backendEnv: (base, options = {}) => backendEnv(base, current(), options) };
}

module.exports = { serverChoice, backendRoutes, savedChoice, engineFor, backendEnv, stopWords, startWords, FILE, OLD_FILE, CHANGED, NO_STOP_ROUTE };
