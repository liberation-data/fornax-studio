'use strict';

// What leaves Studio's window for the system: a web page or a new mail, opened in the system's browser or mail app.
// Model replies are drawn in Studio's page (#69), and a link in one is untrusted, so anything else (javascript:, file:,
// a custom app scheme) is never handed to the system, and nothing navigates Studio's own window away from its page.

/** Whether `url` may be opened outside Studio: http, https or mailto only. */
function external(url) {
  try {
    const { protocol } = new URL(url);
    return protocol === 'http:' || protocol === 'https:' || protocol === 'mailto:';
  } catch {
    return false;
  }
}

/**
 * Keeps `webContents` on Studio's page at `home`: a window a link opens goes to the system's browser when external()
 * allows it, and is never opened in Studio; a navigation away from `home` is stopped and handled the same way.
 */
function keepOnPage(webContents, home, openExternal) {
  const away = url => {
    if (external(url)) openExternal(url);
  };
  webContents.setWindowOpenHandler(({ url }) => {
    away(url);
    return { action: 'deny' };
  });
  webContents.on('will-navigate', (event, url) => {
    if (url === home || url.startsWith(`${home}/`)) return;
    event.preventDefault();
    away(url);
  });
}

module.exports = { external, keepOnPage };
