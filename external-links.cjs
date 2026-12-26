'use strict';

const dns = require('node:dns').promises;
const net = require('node:net');

// What leaves Studio's window for the system: a web page or a new mail, opened in the system's browser or mail app.
// Model replies are drawn in Studio's page (#69), and a link in one is untrusted, so anything else (javascript:, file:,
// a custom app scheme) is never handed to the system, nor is an address on this computer (#352), and nothing navigates
// Studio's own window away from its page.

/**
 * Whether a URL's hostname, as `new URL` gives it, names this computer: localhost and any *.localhost, 127.0.0.0/8,
 * 0.0.0.0, and ::1, :: or an IPv4-mapped one of those in brackets. Other names are looked up by openOutside(). `new URL`
 * has already taken off any user:password@, lowercased the name and written 127.1, 2130706433 or 0x7f.0.0.1 as
 * 127.0.0.1; trailing dots are taken off here.
 */
function loopback(hostname) {
  const host = hostname.replace(/\.+$/, '');
  if (host === 'localhost' || host.endsWith('.localhost')) return true;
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
 * Whether `url` may be opened outside Studio: http, https or mailto only, and never an address on this computer (a name
 * that resolves to one is caught by openOutside()). Studio's own pages are reached in Studio, and a link to another
 * local server in a model's reply has no business in the browser.
 */
function external(url) {
  try {
    const { protocol, hostname } = new URL(url);
    if (protocol === 'mailto:') return true;
    // A host of dots only (http://./) names nothing: refused here, quietly, rather than by a failed lookup's log line.
    return (protocol === 'http:' || protocol === 'https:') && hostname.replace(/\.+$/, '') !== '' && !loopback(hostname);
  } catch {
    return false;
  }
}

/**
 * Whether an address `lookup` gives (127.0.0.1, ::1, ::ffff:127.0.0.1, ...) is on this computer, as loopback() has it. A
 * zone id (::1%lo) is taken off first: new URL refuses one.
 */
function loopbackAddress(address) {
  const bare = address.replace(/%.*$/, '');
  try {
    return loopback(new URL(`http://${net.isIPv6(bare) ? `[${bare}]` : bare}/`).hostname);
  } catch {
    return false;
  }
}

/** `url` without any user:password@, for the log. */
function withoutCredentials(url) {
  const shown = new URL(url);
  shown.username = '';
  shown.password = '';
  return shown.href;
}

/**
 * The lookup errors that mean the name doesn't exist. Node reports getaddrinfo's EAI_NONAME and EAI_NODATA as ENOTFOUND;
 * the raw codes are here in case a platform passes them through.
 */
const NOT_FOUND = new Set(['ENOTFOUND', 'EAI_NONAME', 'EAI_NODATA']);

/** How long openOutside() waits for a name's lookup before giving up on the link. */
const WAIT = 5000;

/**
 * Opens `url` with `openExternal` when external() allows it and the name doesn't resolve to this computer (#352): any name
 * the hosts file maps to a loopback address (localhost.localdomain, ip6-localhost, one the user added) or a DNS name that
 * answers with one (127.0.0.1.nip.io). `lookup` is dns.promises.lookup, which reads the hosts file as the browser's lookup
 * does. A name the resolver says doesn't exist (NOT_FOUND) is opened: it can't reach this computer through the system's
 * resolver, and the browser (or its proxy) may still find it. Any other failure (a resolver that can't answer now, a name
 * lookup refuses, an error not known here) opens nothing and throws, as does a lookup with no answer in `wait` ms, so a
 * link doesn't open long after its click.
 */
async function openOutside(url, openExternal, lookup = dns.lookup, wait = WAIT) {
  if (!external(url)) return false;
  const { protocol, hostname } = new URL(url);
  if (protocol !== 'mailto:' && !net.isIP(hostname.replace(/^\[|\]$/g, ''))) {
    const name = hostname.replace(/\.+$/, '');
    let timer;
    const late = new Promise(resolve => { timer = setTimeout(resolve, wait, null); });
    let addresses;
    try {
      addresses = await Promise.race([lookup(name, { all: true }), late]);
    } catch (error) {
      // Only a name that doesn't exist is opened: see above. The error's own message isn't passed on.
      if (!NOT_FOUND.has(error?.code)) {
        throw new Error(`Lookup of ${name} failed (${error?.code ?? 'no code'}); ${withoutCredentials(url)} not opened`);
      }
      addresses = [];
    } finally {
      clearTimeout(timer);
    }
    if (addresses === null) throw new Error(`No answer for ${name} in ${wait} ms; ${withoutCredentials(url)} not opened`);
    if (addresses.some(({ address }) => loopbackAddress(address))) return false;
  }
  await openExternal(url);
  return true;
}

/**
 * The one way a link leaves Studio: a function that hands a URL to openOutside() without waiting for it, and gives
 * `logError` what fails (a lookup with no answer, `openExternal` refusing). keepOnPage() and the Help menu use it.
 */
function outside(openExternal, { logError, lookup, wait } = {}) {
  return url => {
    openOutside(url, openExternal, lookup, wait).catch(error => logError?.('[Electron] Could not open a link:', error));
  };
}

/**
 * Keeps `webContents` on Studio's page at `home`: a window a link opens goes to `away` (an outside()), and is never opened
 * in Studio; a navigation away from `home` is stopped and handled the same way.
 */
function keepOnPage(webContents, home, away) {
  // The window is denied at once (the handler can't wait); away() looks the name up after.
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

module.exports = { external, loopback, openOutside, outside, keepOnPage, NOT_FOUND, WAIT };
