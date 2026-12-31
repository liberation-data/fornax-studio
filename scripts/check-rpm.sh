#!/bin/bash
# check-rpm.sh <new.rpm> [<old.rpm>...]: run as root in a throwaway Fedora container. Installs the package for real, so
# its scripts run, then upgrades to it from each old one, and checks what is left each time: the app's and the fornax
# command's links, the installed-by-package marker (dnf's, for /opt/Fornax Studio) and the machine's install record, and after removing it, none. A dnf or scriptlet failure fails. FORNAX_VERSION: what `fornax
# --version` must say, when it is known. An old package that isn't older is skipped: dnf would install the
# new one over it, as a downgrade.
set -euo pipefail
new=$1; shift
# no tsflags here: dnf ignores an unknown one with a warning, and tsflags=test would run no script
dnf() { command dnf -y -q --setopt=install_weak_deps=False "$@" > /tmp/dnf.log 2>&1 || { cat /tmp/dnf.log; return 1; }
        # a scriptlet that fails doesn't fail dnf
        if grep -iE 'scriptlet failed|error in .*scriptlet|(scriptlet|script).*(error|exit status [1-9])' /tmp/dnf.log; then cat /tmp/dnf.log; return 1; fi; }
marker=/usr/share/fornax-studio/installed-by-package
record=/usr/share/fornax4j/install.json
present() {
  local out
  test -x /usr/bin/fornax-studio || { echo "$1: no /usr/bin/fornax-studio"; return 1; }
  # the package owns the marker that tells Studio dnf updates it (package-install.cjs)
  grep -qx 'manager=dnf' "$marker" 2>/dev/null && grep -qx 'package=fornax-studio' "$marker" \
    && grep -qx 'prefix=/opt/Fornax Studio' "$marker" && grep -qx 'setup=https://packages.liberation-data.com' "$marker" || { echo "$1: $marker isn't dnf's for /opt/Fornax Studio"; return 1; }
  head -n 5 /usr/bin/fornax | grep -q '^# fornax-studio-launcher' || { echo "$1: /usr/bin/fornax isn't the package's"; return 1; }
  # the machine's install record, which fornax-api reads to find /usr/bin/fornax (fornax4j#1457): dnf's, the package's,
  # 0644 and the installer's (root's)
  [ -f "$record" ] && [ ! -L "$record" ] && [ "$(stat -c '%a %u' "$record")" = "644 $(id -u)" ] \
    && grep -q '"launcher": "/usr/bin/fornax"' "$record" && grep -q '"installedBy": "dnf"' "$record" \
    && grep -q '"package": "fornax-studio"' "$record" || { echo "$1: $record isn't dnf's for /usr/bin/fornax"; return 1; }
  out=$(env -u JAVA_HOME PATH=/usr/bin:/bin fornax --version); echo "$1: fornax --version: $out"
  [ -z "${FORNAX_VERSION:-}" ] || [ "${out##* }" = "$FORNAX_VERSION" ] || { echo "$1: expected $FORNAX_VERSION"; return 1; }
}
absent() {
  local f
  for f in /usr/bin/fornax-studio /usr/bin/fornax "$marker" "$record"; do
    if [ -e "$f" ] || [ -L "$f" ]; then echo "$1: $f is still there"; return 1; fi
  done
}
pkg=$(rpm -qp --qf '%{NAME}' "$new")
version=$(rpm -qp --qf '%{VERSION}' "$new")
dnf install "$new"; present "new install"
dnf remove "$pkg"; absent "removed"
for old in "$@"; do
  v=$(rpm -qp --qf '%{VERSION}' "$old")
  if [ "$(printf '%s\n' "$v" "$version" | sort -V | tail -n 1)" = "$v" ]; then echo "from $v: not older than $version, skipped"; continue; fi
  dnf install "$old"; dnf install "$new"; present "upgraded from $v"
  dnf remove "$pkg"; absent "removed after $v"
done
echo "The rpm installs, upgrades and is removed cleanly"
