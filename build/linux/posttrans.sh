#!/bin/bash
# The .rpm's last script, after everything else in the transaction. On an upgrade, the old version's after-remove script runs
# after the new version's after-install: 0.2.1's takes /usr/bin/fornax-studio with it, so it is put back here.
if [ -x '/opt/Fornax Studio/fornax-studio' ] && [ ! -e /usr/bin/fornax-studio ]; then
  if type update-alternatives >/dev/null 2>&1; then
    update-alternatives --install /usr/bin/fornax-studio fornax-studio '/opt/Fornax Studio/fornax-studio' 100 \
      || ln -sf '/opt/Fornax Studio/fornax-studio' /usr/bin/fornax-studio
  else
    ln -sf '/opt/Fornax Studio/fornax-studio' /usr/bin/fornax-studio
  fi
fi
