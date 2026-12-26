'use strict';

// What leaves Studio's window for the system: a web page or a new mail, opened in the system's browser or mail app.
// Model replies are drawn in Studio's page (#69), and a link in one is untrusted, so anything else (javascript:, file:,
// a custom app scheme) is never handed to the system, nor is an address on this computer (#352), and nothing navigates
// Studio's own window away from its page.

/**
 * The other names a system's own /etc/hosts gives this computer out of the box: Fedora's and Red Hat's (localhost4,
 * localhost.localdomain, ...) and Debian's and Ubuntu's (ip6-localhost, ip6-loopback). The browser a link opens in looks
 * them up there, so they reach this computer as surely as localhost does.
 */
const HOSTS_NAMES = new Set(['localhost.localdomain', 'localhost4', 'localhost4.localdomain4', 'localhost6',
  'localhost6.localdomain6', 'ip6-localhost', 'ip6-loopback']);

/**
 * Whether a URL's hostname, as `new URL` gives it, names this computer: localhost and any *.localhost, the names in
 * HOSTS_NAMES, 127.0.0.0/8,
 * 0.0.0.0, and ::1, :: or an IPv4-mapped one of those in brackets. `new URL` has already taken off any user:password@,
 * lowercased the name and written 127.1, 2130706433 or 0x7f.0.0.1 as 127.0.0.1; trailing dots are taken off here.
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

/**
 * Whether `url` may be opened outside Studio: http, https or mailto only, and never an address on this computer. Studio's
 * own pages are reached in Studio, and a link to another local server in a model's reply has no business in the browser.
 */
function external(url) {
  try {
    const { protocol, hostname } = new URL(url);
    if (protocol === 'mailto:') return true;
    return (protocol === 'http:' || protocol === 'https:') && !loopback(hostname);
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

module.exports = { external, loopback, keepOnPage };
