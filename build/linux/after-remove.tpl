#!/bin/bash
# The .deb's and .rpm's after-remove script: electron-builder's own (app-builder-lib 26.18.0,
# templates/linux/after-remove.tpl), with one change (below), then the fornax command. electron-builder fills in the ${...} macros, so
# the fornax part uses none.


# Delete the link to the binary
# update-alternatives --remove <name> <path>: 'path' must be the registered alternative binary,
# not the generic symlink — see https://man7.org/linux/man-pages/man1/update-alternatives.1.html
# Not electron-builder's: only when the app has gone. On an upgrade this runs after the new version's after-install, with
# its files in place, and would take the link that one just made.
if [ ! -e '/opt/${sanitizedProductName}/${executable}' ]; then
  if type update-alternatives >/dev/null 2>&1; then
    update-alternatives --remove '${executable}' '/opt/${sanitizedProductName}/${executable}'
  else
    rm -f '/usr/bin/${executable}'
  fi
fi

APPARMOR_PROFILE_DEST='/etc/apparmor.d/${executable}'

# Remove and unload apparmor profile.
if [ -f "$APPARMOR_PROFILE_DEST" ]; then
  # Unload the profile from the running kernel before deleting the file so the
  # policy is not left enforced until the next reboot.  Mirror the chroot guard
  # used in the after-install script — live AppArmor operations are not
  # meaningful inside a chroot.
  # https://wiki.debian.org/AppArmor/HowToUse
  if apparmor_status --enabled > /dev/null 2>&1; then
    if ! { [ -x '/usr/bin/ischroot' ] && /usr/bin/ischroot; } && hash apparmor_parser 2>/dev/null; then
      apparmor_parser --remove "$APPARMOR_PROFILE_DEST" || true
    fi
  fi
  rm -f "$APPARMOR_PROFILE_DEST"
fi
# The fornax command: /usr/bin/fornax goes when it is Fornax Studio's and the app has gone. An upgrade runs this after the
# new version's files are in place (dpkg's postrm upgrade, rpm's %postun with $1 = 1), so the app's server jar is
# still there then, and the /usr/bin/fornax the new version just wrote stays. A file, not a folder: rpm leaves the app's
# folders behind, empty. The machine's install record (fornax4j#1457) goes with it, when it is Fornax Studio's: one
# another package wrote (the fornax4j package's) stays, and so does its folder.
if [ ! -e '/opt/${sanitizedProductName}/resources/server/fornax-studio-server.jar' ]; then
  if [ -f /usr/bin/fornax ] && [ ! -L /usr/bin/fornax ] && head -n 5 /usr/bin/fornax | grep -q '^# fornax-studio-launcher'; then
    rm -f /usr/bin/fornax
  fi
  if [ -f /usr/share/fornax4j/install.json ] && [ ! -L /usr/share/fornax4j/install.json ] \
      && grep -q '"package": *"fornax-studio"' /usr/share/fornax4j/install.json; then
    rm -f /usr/share/fornax4j/install.json
    rmdir /usr/share/fornax4j 2>/dev/null || true
  fi
fi
