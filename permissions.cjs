'use strict';

// What Studio's window may ask of the browser engine (#352). Electron grants every permission when an app sets no
// handler; Studio's page needs only two, and only its own page gets them:
// - clipboard-sanitized-write: the Copy buttons (a reply, a transcript, the log, the server's address, Desk's code blocks)
//   call navigator.clipboard.writeText;
// - fullscreen: the Video window's player has a full-screen button, which calls requestFullscreen.
// Everything else (microphone, camera, notifications, location, MIDI, clipboard reads, ...) is refused.

/** The permissions Studio's page uses. */
const ALLOWED = new Set(['clipboard-sanitized-write', 'fullscreen']);

/** The origin of `url`, or null when it isn't one. */
function originOf(url) {
  try {
    const { origin } = new URL(url);
    return origin === 'null' ? null : origin;
  } catch {
    return null;
  }
}

/** Whether `permission`, asked by a page at `requesting` (a URL or an origin), is granted, with Studio's page at `home`. */
function permitted(permission, requesting, home) {
  if (!ALLOWED.has(permission)) return false;
  const from = originOf(requesting);
  return from !== null && from === originOf(home);
}

/** Answers `session`'s permission requests and checks by permitted(). */
function guardPermissions(session, home) {
  session.setPermissionRequestHandler((_webContents, permission, callback, details) =>
    callback(permitted(permission, details?.requestingUrl, home)));
  session.setPermissionCheckHandler((_webContents, permission, requestingOrigin) => permitted(permission, requestingOrigin, home));
}

module.exports = { ALLOWED, permitted, guardPermissions };
