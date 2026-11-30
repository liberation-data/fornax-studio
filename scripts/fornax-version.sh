#!/bin/sh
# fornax-version.sh <commit> < tags: the version of the Fornax release that is at this commit ("0.3.2" for v0.3.2), or
# nothing when none is: a development build, whose fornax command then says -SNAPSHOT. The tags are `git ls-remote`'s lines
# ("<commit> refs/tags/v0.3.2"; an annotated tag's commit is on its ^{} line).
#
# With RELEASE_TAG set (a Studio release being built), the two must agree: fornax.ref must be that Fornax release, as a
# Fornax release ships the Studio of its version (fornax#220). Anything else fails.
set -eu
commit=$1
case "$commit" in *[!0-9a-f]*|'') echo "fornax.ref isn't a commit: '$commit'" >&2; exit 1 ;; esac
[ ${#commit} = 40 ] || { echo "fornax.ref isn't a full commit: '$commit'" >&2; exit 1; }
version=$(sed -nE "s|^$commit[[:space:]]+refs/tags/v([0-9]+(\.[0-9]+)+)(\^\{\})?\$|\1|p" | sort -V | tail -n 1)
if [ -n "${RELEASE_TAG:-}" ] && [ "$RELEASE_TAG" != "v$version" ]; then
  echo "Studio $RELEASE_TAG is built on Fornax ${version:-$commit, which is no release}: set fornax.ref to Fornax $RELEASE_TAG's commit" >&2
  exit 1
fi
printf '%s\n' "$version"
