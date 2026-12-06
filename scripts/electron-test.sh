#!/bin/sh
# Starts the built Studio for a test or a check without a window on anyone's screen. On Linux it runs under Xvfb, on
# X11 (Electron would otherwise look for Wayland). Where there's no Xvfb (macOS, Windows, or Linux without
# xorg-x11-server-Xvfb), it says so and opens the window in the background instead: no focus taken, small, at the
# bottom right. A run that's meant to be seen is `npm run electron`. Arguments go to Electron.
set -eu
cd "$(dirname "$0")/.."
if [ "$(uname -s)" = Linux ] && command -v xvfb-run > /dev/null 2>&1; then
  exec env -u WAYLAND_DISPLAY xvfb-run -a npx electron . --ozone-platform=x11 "$@"
fi
echo "electron-test: no xvfb-run here, so the window will be visible; opening it in the background, without focus." >&2
[ "$(uname -s)" = Linux ] && echo "electron-test: install Xvfb (dnf install xorg-x11-server-Xvfb, apt install xvfb) to hide it." >&2
FORNAX_STUDIO_TEST_WINDOWS=background exec npx electron . "$@"
