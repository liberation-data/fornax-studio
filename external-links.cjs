'use strict';

// What leaves Studio's window for the system: a web page or a new mail, opened in the system's browser or mail app.
// Model replies are drawn in Studio's page (#69), and a link in one is untrusted, so anything else (javascript:, file:,
// a custom app scheme) is never handed to the system, nor is an address on this computer (#352), and nothing navigates
// Studio's own window away from its page.

// The names default Fedora, Debian and Ubuntu hosts files give this computer, besides localhost.
const HOSTS_NAMES = new Set(['localhost.localdomain', 'localhost4', 'localhost4.localdomain4', 'localhost6',
  'localhost6.localdomain6', 'ip6-localhost', 'ip6-loopback']);

/**
 * Whether a URL's hostname, as `new URL` gives it, names this computer: localhost and any *.localhost, the names in
 * HOSTS_NAMES, 127.0.0.0/8, 0.0.0.0, and ::1, :: or an IPv4-mapped one of those in brackets. No name is looked up. `new
 * URL` has already taken off any user:password@, lowercased the name and written 127.1, 2130706433 or 0x7f.0.0.1 as
 * 127.0.0.1; trailing dots are taken off here.
 */
function loopback(hostname) {
  const host = hostname.replace(/\.+$/, '');
  if (host === 'localhost' || host.endsWith('.localhost') || HOSTS_NAMES.has(host)) return true;
  const v4 = /^(\d+)\.\d+\.\d+\.\d+$/.exec(host);
  if (v4) return v4[1] === '127' || host === '0.0.0.0';
  if (host === '[::1]' || host === '[::]') return true;
  // ::ffff:127.0.0.1 is written [::ffff:7f00:1], and ::ffff:0.0.0.0 [::ffff:0:0].
  const mapped = /^\[::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})\]$/.exec(host);
  if (!mapped) return false;
  const high = parseInt(mapped[1], 16);
  return high >> 8 === 127 || (high === 0 && parseInt(mapped[2], 16) === 0);
}

/** Whether `url` is a web address on this computer, as loopback() has it. */
function onThisComputer(url) {
  try {
    const { protocol, hostname } = new URL(url);
    return (protocol === 'http:' || protocol === 'https:') && loopback(hostname);
  } catch {
    return false;
  }
}

/**
 * Whether `url` may be opened outside Studio: http, https or mailto only, and never an address on this computer. Studio's
 * own pages are reached in Studio, and a link to another local server in a model's reply has no business in the browser.
 */
function external(url) {
  try {
    const { protocol, hostname } = new URL(url);
    if (protocol === 'mailto:') return true;
    // A host of dots only (http://./) names nothing.
    return (protocol === 'http:' || protocol === 'https:') && hostname.replace(/\.+$/, '') !== '' && !loopback(hostname);
  } catch {
    return false;
  }
}

/**
 * The one way a link leaves Studio: a function that hands a URL external() allows to `openExternal`, and gives
 * `logError` a refusal of `openExternal`'s. A web link to this computer is refused with a line in the log, without its
 * user and password; other refusals (javascript:, file:, ...) are quiet. keepOnPage() and the Help menu use it.
 */
function outside(openExternal, { logError } = {}) {
  return url => {
    if (!external(url)) {
      if (onThisComputer(url)) {
        const shown = new URL(url);
        shown.username = '';
        shown.password = '';
        logError?.(`[Electron] Not opened: ${shown.href} is an address on this computer`);
      }
      return;
    }
    // A Promise, so a throw from openExternal is logged as its rejection is.
    new Promise(resolve => resolve(openExternal(url)))
      .catch(error => logError?.('[Electron] Could not open a link:', error));
  };
}

/**
 * Keeps `webContents` on Studio's page at `home`: a window a link opens goes to `away` (an outside()), and is never opened
 * in Studio; a navigation away from `home` is stopped and handled the same way.
 */
function keepOnPage(webContents, home, away) {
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

module.exports = { external, loopback, outside, keepOnPage };
