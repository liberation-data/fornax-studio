#!/bin/sh
# fornax-launcher.sh <resources> <file> [<record> <how>]: writes the fornax command to <file>, for the .deb and .rpm, whose
# after-install script runs it as root with the app's resources folder, /usr/bin/fornax, /usr/share/fornax4j/install.json
# and its own first argument. It renders the launcher the app ships (server/fornax-cli/bin/fornax) with the app's own Java,
# the fornax command's jars and the app's natives, the way the app's "Install fornax command…" does (fornax-command.cjs;
# the tests check the two agree).
#
# Then, given <record>, it writes the machine's install record there (fornax4j#1457), which fornax-api reads to find
# <file>: {"format": 1, "launcher": <file>, "version": <the fornax command's>, "installedBy": "dnf" or "apt",
# "package": "fornax-studio"}, 0644 in a folder 0755. <how> tells the two apart: rpm's %post is given a number (1 on an
# install, 2 on an upgrade), deb's postinst a word ("configure"). A record another package wrote (the fornax4j package's,
# later) is left as it is, and after-remove.tpl removes Studio's.
#
# It leaves <file> alone when it is a fornax that isn't Fornax Studio's, and writes no record then; it does nothing when
# this build has no fornax command. It never fails the install.
set -u
res=$1
out=$2
record=${3-}
how=${4-}
marker="# fornax-studio-launcher: Fornax Studio wrote this file, and its Uninstall fornax command removes it."
template=$res/server/fornax-cli/bin/fornax
lib=$res/server/fornax-cli/lib
[ -f "$template" ] && [ -d "$lib" ] || exit 0

if [ -e "$out" ] || [ -L "$out" ]; then
  if [ -L "$out" ] || ! head -n 5 "$out" | grep -q '^# fornax-studio-launcher'; then
    echo "Fornax4j Studio: $out is a fornax command that isn't Fornax4j Studio's; left as it is" >&2
    exit 0
  fi
fi
for p in @FORNAX_JAVA@ @FORNAX_CLI_LIB@ @FORNAX_LIBRARY_PATH@; do
  grep -qF "'$p'" "$template" || { echo "Fornax4j Studio: the fornax launcher has no '$p'; $out not written" >&2; exit 0; }
done

# A path as the replacement in sed's s|...|...|: a ' becomes '\'' (it goes inside single quotes), and \ & | are escaped.
esc() { printf '%s' "$1" | sed -e "s/'/'\\\\''/g" -e 's/[\\&|]/\\&/g'; }
java=$res/server/jre/bin/java
natives=$res/server/native

tmp=$out.fornax-studio-$$
# The #! line, the marker, then the rest with the placeholders filled in; a path left out keeps its placeholder, for
# the launcher's default. The sed expressions hold spaces when the paths do, so they go through set --.
render() {
  sed -n 1p "$template"
  printf '%s\n' "$marker"
  set -- -e 1d
  [ -e "$java" ] && set -- "$@" -e "s|'@FORNAX_JAVA@'|'$(esc "$java")'|"
  set -- "$@" -e "s|'@FORNAX_CLI_LIB@'|'$(esc "$lib")'|"
  [ -e "$natives" ] && set -- "$@" -e "s|'@FORNAX_LIBRARY_PATH@'|'$(esc "$natives")'|"
  sed "$@" "$template"
}
# A string as it goes inside JSON's double quotes: \ and " escaped.
json() { printf '%s' "$1" | sed -e 's/[\\"]/\\&/g'; }

# The machine's install record, beside a fornax command of Fornax Studio's.
write_record() {
  case "$how" in
    [0-9]*) by=dnf ;;
    '') echo "Fornax4j Studio: no package manager named; $record not written" >&2; return 0 ;;
    *) by=apt ;;
  esac
  if [ -e "$record" ] || [ -L "$record" ]; then
    if [ -L "$record" ] || [ ! -f "$record" ] || ! grep -q '"package": *"fornax-studio"' "$record"; then
      echo "Fornax4j Studio: $record is another package's install record; left as it is" >&2
      return 0
    fi
  fi
  version=
  for jar in "$lib"/fornax-cli-[0-9]*.jar; do
    [ -f "$jar" ] || continue
    v=$(basename "$jar" .jar); v=${v#fornax-cli-}
    case "$v" in *[!0-9A-Za-z.+-]*) ;; *) version=$v ;; esac
  done
  field=
  [ -z "$version" ] || field="\"version\": \"$version\", "
  dir=$(dirname "$record")
  next=$record.fornax-studio-$$
  if { [ -d "$dir" ] || { mkdir -p "$dir" && chmod 755 "$dir"; }; } \
      && printf '{"format": 1, "launcher": "%s", %s"installedBy": "%s", "package": "fornax-studio"}\n' "$(json "$out")" "$field" "$by" > "$next" \
      && chmod 644 "$next" && mv -f "$next" "$record"; then
    :
  else
    rm -f "$next"
    echo "Fornax4j Studio: could not write $record" >&2
  fi
}

if render > "$tmp" && chmod 755 "$tmp" && mv -f "$tmp" "$out"; then
  [ -z "$record" ] || write_record
else
  rm -f "$tmp"
  echo "Fornax4j Studio: could not write $out" >&2
fi
exit 0
