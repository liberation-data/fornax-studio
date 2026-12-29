// preload.cjs: what the desktop app lends the studio's page: which system it is on, a way to show a file the studio made
// (an image, a song) in the system's file manager, the app's menu bar, the theme, what is running, the log, setting the Hugging
// Face token, and where models run. Nothing else crosses.
const { contextBridge, ipcRenderer } = require('electron');

// What the app sends, alone: the event that carries it carries ipcRenderer.
function hear(channel, listener) {
  const heard = (_event, what) => listener(what);
  ipcRenderer.on(channel, heard);
  return () => ipcRenderer.removeListener(channel, heard);
}

contextBridge.exposeInMainWorld('studioNative', {
  platform: process.platform,
  showFile: file => ipcRenderer.send('studio:show-file', file),
  // The app's menu bar (desk's MenuHost): the page publishes its menus as data, and is told the id of the item chosen.
  menus: {
    publish: menus => ipcRenderer.send('studio:menus', menus),
    onSelect: listener => hear('studio:menu-chosen', listener),
  },
  // The theme the page has, so the app's own chrome is in it too, and the next window starts in it.
  setTheme: theme => ipcRenderer.send('studio:theme', theme),
  // What is running, for the About window.
  about: () => ipcRenderer.invoke('studio:about'),
  // The log, for the Logs window: what is kept, what is added, older pages of its file, and opening that file. It names no file.
  logs: {
    start: () => ipcRenderer.invoke('studio:logs'),
    stop: () => ipcRenderer.send('studio:logs-stop'),
    older: before => ipcRenderer.invoke('studio:logs-older', before),
    open: () => ipcRenderer.invoke('studio:logs-open'),
    onLines: listener => hear('studio:logs-lines', listener),
    onBackend: listener => hear('studio:logs-backend', listener),
  },
  // The Hugging Face token for gated models: the page can set or clear it, and learn whether one is kept, never read it.
  hubToken: () => ipcRenderer.invoke('studio:hub-token'),
  saveHubToken: token => ipcRenderer.invoke('studio:hub-token-save', token),
  // The key other apps use with the server in the backend: whether there is one, and a copy to the clipboard; never the key.
  serverKey: () => ipcRenderer.invoke('studio:server-key'),
  copyServerKey: () => ipcRenderer.invoke('studio:server-key-copy'),
  // Where models run, as the app keeps it (server-choice.cjs): the state, and each change to it as the app sends it.
  // Choosing Shared or Private, which starts the backend again with the other engine; Memory's Stop server and Start
  // server, which the backend does. Each is one request; what it did comes as the state.
  serverChoice: () => ipcRenderer.invoke('studio:server-choice'),
  onServerChoice: listener => hear('studio:server-choice-changed', listener),
  saveServerChoice: choice => ipcRenderer.invoke('studio:server-choice-save', choice),
  stopShared: () => ipcRenderer.invoke('studio:shared-stop'),
  startShared: () => ipcRenderer.invoke('studio:shared-start'),
});
