// app-theme.cjs: the page's theme, as the desktop app needs it: for the window's own chrome (title bar, menus, dialogs) and
// for a new window's background until the page has painted, so a start doesn't flash another theme. The page has the
// say (Desk keeps the scheme, theme.ts the palette and the wall); this is its copy, in a file beside the app's settings. Apart from main.cjs, for the tests.
const fs = require('fs');
const path = require('path');

const MODES = ['system', 'light', 'dark'];
const PALETTES = ['fornax', 'neutral'];
const WALLS = ['embers', 'clay'];
const DEFAULT = { mode: 'system', palette: 'fornax', wall: 'embers' };
// The top of --studio-wall in theme.css: Fornax's walls (embers, clay) are the same in light and dark; the neutral palette
// has a plain wall of its own, whichever wall is chosen.
const WALL = {
  embers: { light: '#261b16', dark: '#261b16' },
  clay: { light: '#b2a190', dark: '#b2a190' },
  neutral: { light: '#eceef1', dark: '#17181b' },
};

const cleanTheme = theme => ({
  mode: MODES.includes(theme?.mode) ? theme.mode : DEFAULT.mode,
  palette: PALETTES.includes(theme?.palette) ? theme.palette : DEFAULT.palette,
  wall: WALLS.includes(theme?.wall) ? theme.wall : DEFAULT.wall,
});

/** Which of WALL a theme shows. */
const wallOf = theme => (theme.palette === 'neutral' ? 'neutral' : theme.wall);

function appTheme({ dir, nativeTheme, ipcMain, fromStudio, windows }) {
  const file = path.join(dir, 'theme.json');
  let theme = DEFAULT;
  try {
    theme = cleanTheme(JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch {
    // None kept yet, or not readable: the default, until the page says.
  }
  nativeTheme.themeSource = theme.mode;
  const background = () => WALL[wallOf(theme)][nativeTheme.shouldUseDarkColors ? 'dark' : 'light'];
  const paint = () => windows().forEach(win => win.setBackgroundColor(background()));
  nativeTheme.on('updated', paint);
  ipcMain.on('studio:theme', (event, wanted) => {
    if (!fromStudio(event)) return;
    const next = cleanTheme(wanted);
    if (next.mode === theme.mode && next.palette === theme.palette && next.wall === theme.wall) return;
    theme = next;
    nativeTheme.themeSource = theme.mode;
    paint();
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(file, JSON.stringify(theme));
    } catch {
      // The page keeps the choice all the same; only the next start's first moment is the default's.
    }
  });
  return { background };
}

module.exports = { appTheme, cleanTheme, WALL };
