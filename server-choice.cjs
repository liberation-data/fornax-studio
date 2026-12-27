// server-choice.cjs: Settings → Server's choice of where Studio's models run (fornax-studio#338, fornax4j#1205 step 7).
// Shared, opt-in (fornax4j#1205 decision e): on the Fornax4j Server this user's apps share on this computer, which the backend joins, or starts
// when none runs (FORNAX_STUDIO_ENGINE=shared), and which goes on after Studio quits. Private: in Studio's own pool, in its
// backend, as before (FORNAX_STUDIO_ENGINE=studio), the default. It replaces Other apps' switch (fornax-studio#248), whose choice it
// keeps: on was a server other apps could use, so Shared; off, saved, was the person's own choice of Studio's own, so
// Private. The backend reads its engine once, when it starts, so a change takes effect by the app starting the backend
// again with the other one (`restart`, main.cjs's), at once, after the page has asked about anything that would be lost.
//
// Stop server (Memory's Server area) holds Studio off the shared server: the backend is started again with no engine
// that joins it, so nothing Studio asks starts it again (Fornax.shared joins a stopped server again, starting it, at the
// next request), until the person starts it again or chooses again. The hold lasts while the app runs.
const fs = require('fs');
const path = require('path');

const FILE = 'server-choice.json';
/** Other apps' switch, from before: read only, for the choice it made, until a choice is saved here. */
const OLD_FILE = 'other-apps.json';
const ENGINE = 'FORNAX_STUDIO_ENGINE';
const COMMAND = 'FORNAX_STUDIO_SERVER_COMMAND';
const CHOICES = ['shared', 'private'];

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
 * where none is installed (`serverCommand`, when there is one); held, after Stop server, Studio's own engine with
 * nothing local, so it joins and starts nothing and runs no model; Private, Studio's own. Chosen otherwise: as it is.
 */
function backendEnv(base, { engine, by }, { held = false, serverCommand = null } = {}) {
  if (by !== 'settings') return base;
  if (engine === 'shared' && held) return { ...base, [ENGINE]: 'studio', FORNAX_LOCAL: 'off' };
  if (engine === 'shared') return { ...base, [ENGINE]: 'shared', ...(serverCommand ? { [COMMAND]: serverCommand } : {}) };
  return { ...base, [ENGINE]: 'studio' };
}

/**
 * The choice: what the backend runs now and the IPC Settings and the Server area use. `restart` starts the backend
 * again with what is chosen now (main.cjs's; it rejects when that start fails, or can't be made). Each IPC answers the
 * state ({choice, engine, by, held}), with `failed`, the reason, when the backend couldn't be started again; or null
 * when refused (not Studio's page, not a choice, not saved). One change at a time: a second waits for the first.
 */
function serverChoice({ dir, env = process.env, ipcMain, fromStudio, restart }) {
  let choice = savedChoice(dir);
  let held = false;
  const current = () => engineFor({ env, choice });
  const state = () => ({ choice, ...current(), held });
  let queue = Promise.resolve();
  const inTurn = work => {
    const next = queue.then(work);
    queue = next.catch(() => {});
    return next;
  };
  const restarted = () => restart().then(state, error => ({ ...state(), failed: error?.message ?? String(error) }));

  ipcMain.handle('studio:server-choice', event => (fromStudio(event) ? state() : null));
  ipcMain.handle('studio:server-choice-save', (event, chosen) => {
    if (!fromStudio(event) || !CHOICES.includes(chosen)) return null;
    return inTurn(() => {
      try {
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, FILE), JSON.stringify({ choice: chosen }));
      } catch {
        // Not kept, so the next start would take the old one: the page says it couldn't save, and nothing changes.
        return null;
      }
      const was = choice;
      const wasHeld = held;
      choice = chosen;
      // Choosing again ends a hold from Stop server: Shared is asking for the shared server, and Private leaves it.
      held = false;
      // The environment chooses the engine: saved for when it doesn't, and nothing started again. Shared chosen while
      // held starts the backend again on it, as Start server does.
      if (current().by !== 'settings' || (was === chosen && !wasHeld)) return state();
      return restarted();
    });
  });
  // Before Stop server: the backend let go of the shared server, so that nothing it is asked starts it again.
  ipcMain.handle('studio:shared-hold', event => {
    if (!fromStudio(event)) return null;
    return inTurn(() => {
      const { engine, by } = current();
      if (by !== 'settings' || engine !== 'shared' || held) return state();
      held = true;
      // A backend that didn't start again stopped nothing: Studio isn't held off a server that still runs.
      return restarted().then(answer => {
        if (answer.failed) held = false;
        return answer.failed ? { ...answer, held } : answer;
      });
    });
  });
  // Start server: the backend joins the shared server again, or starts it.
  ipcMain.handle('studio:shared-resume', event => {
    if (!fromStudio(event)) return null;
    return inTurn(() => {
      if (!held) return state();
      held = false;
      return restarted();
    });
  });
  return { current, held: () => held, backendEnv: (base, options = {}) => backendEnv(base, current(), { ...options, held }) };
}

module.exports = { serverChoice, savedChoice, engineFor, backendEnv, FILE, OLD_FILE };
