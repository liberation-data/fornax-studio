// app-menu.cjs: the desktop app's one menu bar. The page's menus (desk's MenuBar, in its host mode) cross as data and join
// the app's own: install the fornax command, the log file, Edit, View, Help (always last) and quit. Apart from main.cjs, which needs
// Electron, so a test can drive it.

const MAX_MENUS = 12;
const MAX_ITEMS = 200;
const MAX_TEXT = 200;

const text = value => (typeof value === 'string' ? value.slice(0, MAX_TEXT) : '');

/** What the page published, kept to the shape and size of a menu: it comes from the page, so nothing of it is trusted. */
function cleanMenus(menus) {
  if (!Array.isArray(menus)) return [];
  return menus.slice(0, MAX_MENUS).filter(menu => menu && text(menu.id) && text(menu.label)).map(menu => ({
    id: text(menu.id),
    label: text(menu.label),
    primary: menu.primary === true,
    items: (Array.isArray(menu.items) ? menu.items : []).slice(0, MAX_ITEMS).flatMap(item => {
      if (item?.type === 'separator') return [{ type: 'separator' }];
      const label = text(item?.label);
      if (item?.type === 'header' && label) return [{ type: 'header', label }];
      // An id is never shortened: the page knows it only whole.
      if (item?.type !== 'item' || !label || typeof item.id !== 'string' || item.id.length > 1000) return [];
      return [{
        type: 'item', id: item.id, label, detail: text(item.detail), shortcut: text(item.shortcut), enabled: item.enabled !== false,
        ...(typeof item.checked === 'boolean' ? { checked: item.checked } : {}),
        ...(item.showOnly === true ? { showOnly: true } : {}),
      }];
    }),
  }));
}

const MODIFIERS = { mod: 'CommandOrControl', ctrl: 'Control', alt: 'Alt', option: 'Alt', shift: 'Shift' };
const KEYS = {
  comma: ',', space: 'Space', ' ': 'Space', backquote: '`', esc: 'Escape', escape: 'Escape', enter: 'Enter', return: 'Enter',
  arrowup: 'Up', arrowdown: 'Down', arrowleft: 'Left', arrowright: 'Right', backspace: 'Backspace', delete: 'Delete', tab: 'Tab',
  home: 'Home', end: 'End', pageup: 'PageUp', pagedown: 'PageDown',
};

/**
 * A desk shortcut ('mod+alt+a') as an Electron accelerator, or null when the page keeps it: desk binds one without `mod`
 * itself (an Alt-only key in a menu would stop a Mac user typing that character). Null too for one Electron couldn't
 * read, as a bad accelerator throws and would take the whole menu with it.
 */
function accelerator(shortcut) {
  const parts = shortcut.toLowerCase().split('+');
  const key = parts.pop();
  if (!parts.includes('mod') || !parts.every(part => Object.hasOwn(MODIFIERS, part))) return null;
  const name = Object.hasOwn(KEYS, key) ? KEYS[key] : /^([a-z0-9]|f([1-9]|1\d|2[0-4])|[[\]`\-=\;',./])$/.test(key) ? key.toUpperCase() : null;
  return name && [...new Set(parts.map(part => MODIFIERS[part])), name].join('+');
}

// Electron takes & for a mnemonic, and drops it.
const plain = label => label.replaceAll('&', '&&');

function pageItem(item, choose) {
  if (item.type === 'separator') return { type: 'separator' };
  const label = plain(item.detail ? `${item.label} (${item.detail})` : item.label);
  if (item.type === 'header') return { label, enabled: false };
  const key = accelerator(item.shortcut);
  return {
    label,
    enabled: item.enabled,
    // A shortcut the page binds itself (desk's showOnly, an action's) is shown beside the item but not bound here, or it would run twice.
    ...(key ? { accelerator: key, ...(item.showOnly ? { registerAccelerator: false } : {}) } : {}),
    ...(item.checked === undefined ? {} : { type: 'checkbox', checked: item.checked }),
    click: menuItem => {
      // Electron flips a checkbox as it is chosen, but only the page knows whether it changed: it publishes if so.
      if (item.checked !== undefined && menuItem) menuItem.checked = item.checked;
      choose(item.id);
    },
  };
}

/**
 * Help's links, as the page's own Help menu has them for a browser (src/studio/menus.ts; a test holds the two the same). Stars
 * all go to the library's repo, so the one count people see on GitHub and fornax4j.org grows.
 */
const HELP_LINKS = [
  { label: 'Fornax4j Website', url: 'https://fornax4j.org' },
  { label: 'Star Fornax4j on GitHub', url: 'https://github.com/liberation-data/fornax4j' },
  { label: 'Report an Issue…', url: 'https://github.com/liberation-data/fornax-studio/issues/new' },
];

/** Groups of items with a separator between them, and none round an empty group. */
const grouped = groups => groups.filter(group => group.length).flatMap((group, i) => (i ? [{ type: 'separator' }, ...group] : group));

/**
 * The menu bar as an Electron template. `menus` are the page's (cleanMenus): its own (`primary`), Window and Help join the app's,
 * the rest go between them. Help is always last, the right-most menu. With none, as while the page loads, the app's own
 * commands are all still there.
 */
function menuTemplate({ platform, name, menus, choose, commands, showLog, openLink }) {
  const isMac = platform === 'darwin';
  const items = menu => (menu?.items ?? []).map(item => pageItem(item, choose));
  const primary = menus.find(menu => menu.primary);
  const windows = menus.find(menu => !menu.primary && menu.id === 'window');
  const help = menus.find(menu => !menu.primary && menu.id === 'help');
  const rest = menus.filter(menu => menu !== primary && menu !== windows && menu !== help);
  const submenu = menu => ({ label: plain(menu.label), submenu: items(menu) });
  return [
    {
      label: name,
      submenu: grouped([
        items(primary),
        commands,
        [{ label: isMac ? 'Show Log File in Finder' : 'Show Log File', click: showLog }],
        // Labelled here, as Electron would label them with app.name, the internal name, not the one people read.
        isMac ? [{ role: 'hide', label: `Hide ${name}` }, { role: 'hideOthers' }, { role: 'unhide' }] : [],
        [isMac ? { role: 'quit', label: `Quit ${name}` } : { role: 'quit' }],
      ]),
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' }, { role: 'redo' }, { type: 'separator' },
        { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' }, { role: 'forceReload' }, { role: 'toggleDevTools' }, { type: 'separator' },
        { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    ...rest.map(submenu),
    { label: 'Window', submenu: grouped([items(windows), [{ role: 'minimize' }, { role: 'zoom' }, ...(isMac ? [{ role: 'front' }] : [{ role: 'close' }])]]) },
    // Last, whatever the page publishes: Help is the right-most menu.
    { role: 'help', submenu: grouped([items(help), HELP_LINKS.map(({ label, url }) => ({ label: plain(label), click: () => openLink(url) }))]) },
  ];
}

/**
 * The app's menu bar: `set()` shows it, with what the studio's page last published. Only the studio's page may publish
 * (`fromStudio` tells), and what is chosen goes back to the page that published it. `watch` drops a page's menus when it
 * reloads, crashes or closes, so the bar never offers what nothing would answer.
 */
function appMenu({ Menu, ipcMain, fromStudio, ...app }) {
  let menus = [];
  let page = null;
  const choose = id => {
    if (page && !page.isDestroyed()) page.send('studio:menu-chosen', id);
  };
  const set = () => Menu.setApplicationMenu(Menu.buildFromTemplate(menuTemplate({ ...app, commands: app.commands(), menus, choose })));
  const show = next => {
    if (JSON.stringify(next) === JSON.stringify(menus)) return;
    menus = next;
    set();
  };
  const drop = contents => {
    if (page !== contents) return;
    page = null;
    show([]);
  };
  ipcMain.on('studio:menus', (event, published) => {
    if (!fromStudio(event)) return;
    page = event.sender;
    show(cleanMenus(published));
  });
  return {
    set,
    watch(contents) {
      contents.on('did-start-navigation', details => {
        if (details.isMainFrame && !details.isSameDocument) drop(contents);
      });
      contents.on('render-process-gone', () => drop(contents));
      contents.on('destroyed', () => drop(contents));
    },
  };
}

module.exports = { cleanMenus, accelerator, menuTemplate, appMenu, HELP_LINKS };
