#!/usr/bin/env bash
# Builds the Java runtime the packaged app ships, into server/jre: jlink, from the JDK at JAVA_HOME (25 or later), with
# only the modules fornax-studio-server and the fornax command use (as jdeps finds them in the jars), so the app and the
# fornax command it installs need no Java installed. Run it
# after npm run server:build; electron-builder packs server/jre beside the jar, and the app runs server/jre/bin/java.
#
# The modules it links are package.json's deskHost.hostJava.modules (read with node), which tells a Desk host what its own
# Java must have to run the backend in place of server/jre. jdeps' list, over the server jar and the fornax command's jars,
# must be the same, or this fails, printing both: update package.json. Built without the fornax command, the lists may
# differ for that reason alone; set FORNAX_STUDIO_JRE_MODULES then.
#
#   JAVA_HOME                  the JDK to link from (default: the one java on the PATH belongs to)
#   FORNAX_STUDIO_JRE_MODULES    the modules, comma-separated, instead of package.json's (and with no check against jdeps)
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
jar="$here/server/fornax-studio-server.jar"
out="$here/server/jre"
[ -f "$jar" ] || { echo "No $jar: run npm run server:build first" >&2; exit 1; }
jdk="${JAVA_HOME:-$(dirname "$(dirname "$(readlink -f "$(command -v java)")")")}"
[ -x "$jdk/bin/jlink" ] || { echo "No jlink in $jdk: set JAVA_HOME to a JDK 25" >&2; exit 1; }

# The fornax command's jars too, when server:build put them in server/fornax-cli/lib.
jars=("$jar")
for cli in "$here"/server/fornax-cli/lib/*.jar; do [ -f "$cli" ] && jars+=("$cli"); done
if [ -n "${FORNAX_STUDIO_JRE_MODULES:-}" ]; then
  modules="$FORNAX_STUDIO_JRE_MODULES"
else
  # jdeps prints a "Warning: split package" line on stdout, before the list, for each package found both in a named
  # module's jar and elsewhere: not modules, so left out. The server jar holds every Fornax jar it runs on, and so does
  # the fornax command's lib/, since each runs in a Java of its own (java -jar, and lib/* for the command) and never on
  # the other's classpath. Only a named module's packages draw the warning: xz's (lib/xz-*.jar), since Fornax4j 0.3.15.
  found="$("$jdk/bin/jdeps" --multi-release 25 --ignore-missing-deps --print-module-deps "${jars[@]}" \
    | { grep -v '^Warning: ' || true; } | tr ',' '\n' | LC_ALL=C sort -u | paste -sd, -)"
  modules="$(node -p "require(process.argv[1]).deskHost.hostJava.modules.join(',')" "$here/package.json")"
  if [ "$found" != "$modules" ]; then
    echo "jdeps' modules for the jars differ from package.json's deskHost.hostJava.modules, which a Desk host's Java is checked against:" >&2
    echo "  jdeps finds:  $found" >&2
    echo "  package.json: $modules" >&2
    echo "Update deskHost.hostJava.modules in package.json to jdeps' list, sorted." >&2
    exit 1
  fi
fi
rm -rf "$out"
"$jdk/bin/jlink" --add-modules "$modules" --strip-debug --no-man-pages --no-header-files --compress zip-6 --output "$out"
echo "A Java runtime with $modules is in server/jre ($(du -sh "$out" | cut -f1))"
"$out/bin/java" -version
