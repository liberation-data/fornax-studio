// other-apps.cjs: Settings → Other apps' switch, "Let other apps use these models" (fornax-studio#248). On, the app starts
// its backend as FORNAX_STUDIO_ENGINE=server does: the models run on a Fornax4j Server inside it, on this computer only,
// which other apps reach with the key the app keeps (server-keys.cjs). The backend reads that once, when it starts, so a
// change applies at the next start, as Memory's budget does. Kept here, beside the app's settings (as app-theme.cjs keeps
// the theme), since the app must know before the backend starts whether to make the key. Apart from main.cjs, for the tests.
const fs = require('fs');
const path = require('path');

const FILE = 'other-apps.json';
const ENGINE = 'FORNAX_STUDIO_ENGINE';

const set = value => typeof value === 'string' && value.trim() !== '';

/**
 * How this start runs the models, and who chose it: FORNAX_STUDIO_ENGINE when it is set (it wins, as
 * FORNAX_STUDIO_BUDGET_GB wins over the saved budget); else none of Studio's own while FORNAX_SERVER names a server
 * elsewhere, which the backend won't run beside one of its own; else the switch.
 */
function engineAtStart({ env, saved }) {
  if (set(env[ENGINE])) return { server: env[ENGINE].trim().toLowerCase() === 'server', by: 'environment' };
  if (set(env.FORNAX_SERVER)) return { server: false, by: 'fornax-server' };
  return { server: saved, by: 'settings' };
}

/** The environment the backend starts with: the switch's FORNAX_STUDIO_ENGINE=server added when it chose that. */
const backendEnv = (env, engine) => (engine.server && engine.by === 'settings' ? { ...env, [ENGINE]: 'server' } : env);

/** What the switch saved, or off when nothing is saved or the file can't be read. */
function savedIn(dir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, FILE), 'utf8'))?.on === true;
  } catch {
    return false;
  }
}

/**
 * The switch: what this start runs (`engine`, read once) and the IPC Settings uses, which says what is saved, what runs
 * now and who chose it, and saves for the next start (null when refused or not written). Settings asks only from
 * Studio's own page (fromStudio).
 */
function otherApps({ dir, env = process.env, ipcMain, fromStudio }) {
  let saved = savedIn(dir);
  const engine = engineAtStart({ env, saved });
  const state = () => ({ saved, now: engine.server, by: engine.by });
  ipcMain.handle('studio:other-apps', event => (fromStudio(event) ? state() : null));
  ipcMain.handle('studio:other-apps-save', (event, on) => {
    if (!fromStudio(event) || typeof on !== 'boolean') return null;
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, FILE), JSON.stringify({ on }));
    } catch {
      // Not kept, so the next start would take the old one: the page says it couldn't save, rather than the app's error.
      return null;
    }
    saved = on;
    return state();
  });
  return { engine, backendEnv: base => backendEnv(base, engine) };
}

module.exports = { otherApps, engineAtStart, backendEnv, savedIn, FILE };
