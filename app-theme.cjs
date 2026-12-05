// app-theme.cjs: the page's theme, as the desktop app needs it: for the window's own chrome (title bar, menus, dialogs) and
// for a new window's background until the page has painted, so a start doesn't flash another theme. The page has the
// say (Desk keeps the scheme, theme.ts the palette); this is its copy, in a file beside the app's settings. Apart from main.cjs, for the tests.
const fs = require('fs');
const path = require('path');

const MODES = ['system', 'light', 'dark'];
const PALETTES = ['fornax', 'neutral'];
const DEFAULT = { mode: 'system', palette: 'fornax' };
// The top of --studio-wall in theme.css; Fornax's is the same in light and dark.
const WALL = { fornax: { light: '#120b08', dark: '#120b08' }, neutral: { light: '#eceef1', dark: '#17181b' } };

const cleanTheme = theme => ({
  mode: MODES.includes(theme?.mode) ? theme.mode : DEFAULT.mode,
  palette: PALETTES.includes(theme?.palette) ? theme.palette : DEFAULT.palette,
});

function appTheme({ dir, nativeTheme, ipcMain, fromStudio, windows }) {
  const file = path.join(dir, 'theme.json');
  let theme = DEFAULT;
  try {
    theme = cleanTheme(JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch {
    // None kept yet, or not readable: the default, until the page says.
  }
  nativeTheme.themeSource = theme.mode;
  const background = () => WALL[theme.palette][nativeTheme.shouldUseDarkColors ? 'dark' : 'light'];
  const paint = () => windows().forEach(win => win.setBackgroundColor(background()));
  nativeTheme.on('updated', paint);
  ipcMain.on('studio:theme', (event, wanted) => {
    if (!fromStudio(event)) return;
    const next = cleanTheme(wanted);
    if (next.mode === theme.mode && next.palette === theme.palette) return;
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
