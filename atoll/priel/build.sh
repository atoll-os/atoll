#!/bin/sh
# build.sh [OUTDIR]: Priel (atoll-os/priel) as Debian packages (source `priel`: libpriel-0-0, gir1.2-priel-0,
# libpriel-0-dev), built from a release tag's tarball with the debian/ next to this file, against Debian sid. Runs as
# root INSIDE a debian:sid container, for the container's architecture (arm64 or amd64); see README.md. OUTDIR (./out by
# default) gets the .debs and the source package (.dsc, .orig, .debian.tar.*; the LGPL asks for the corresponding
# source). lintian checks the result; an error or a warning fails the build.
# Settings: JOBS (the container's cores).
set -eu

# Priel's tag vUPSTREAM and the sha256 of GitHub's tarball of it; VERSION is UPSTREAM plus the packaging's revision
UPSTREAM=0.0.6
SHA=24286168e9f1956e55330dc40916299e8b1b4c0f2666f0638dee46c2fabdbbf1
VERSION=0.0.6-1
URL=https://github.com/atoll-os/priel/archive/refs/tags/v$UPSTREAM.tar.gz

here=$(cd "$(dirname "$0")" && pwd)
[ "$(id -u)" = 0 ] || { echo "build.sh: run as root, in a debian:sid container" >&2; exit 1; }
mkdir -p "${1:-out}"
out=$(cd "${1:-out}" && pwd)
arch=$(dpkg --print-architecture)
# nocheck: rules builds without Priel's tests (they need a display); test.sh checks the packages
export DEB_BUILD_OPTIONS="parallel=${JOBS:-$(nproc)} nocheck"
log() { echo "build.sh: $*"; }
t0=$(date +%s)

export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq --no-install-recommends build-essential ca-certificates curl xz-utils dpkg-dev debhelper lintian

v=$(dpkg-parsechangelog -l "$here/debian/changelog" -S Version)
[ "$v" = "$VERSION" ] || { echo "build.sh: VERSION $VERSION, debian/changelog $v" >&2; exit 1; }
[ "${VERSION%-*}" = "$UPSTREAM" ] || { echo "build.sh: VERSION $VERSION is not of UPSTREAM $UPSTREAM" >&2; exit 1; }

W=$(mktemp -d /var/tmp/atoll-priel.XXXXXX)
orig=$W/priel_$UPSTREAM.orig.tar.gz
curl -fsSL -o "$orig" "$URL"
echo "$SHA  $orig" | sha256sum -c -
mkdir "$W/src"
tar -xzf "$orig" -C "$W/src" --strip-components=1
cp -r "$here/debian" "$W/src/debian"
cd "$W/src"

# build dependencies from the control file
apt-get build-dep -y -qq --no-install-recommends ./
log "build dependencies installed ($(( $(date +%s) - t0 )) s)"
s=$(date +%s)
dpkg-buildpackage -uc -us > "$W/build.txt" 2>&1 || { tail -60 "$W/build.txt" >&2; exit 1; }
log "built in $(( $(date +%s) - s )) s"
# lintian drops its privileges itself; the tree is root's
lintian --fail-on error,warning --info "$W"/priel_"${VERSION}"_*.changes

cp "$W"/*.deb "$W"/*.dsc "$orig" "$W"/*.debian.tar.* "$out/"
log "debs ($arch) in $(( $(date +%s) - t0 )) s"
ls -l "$out"
rm -rf "$W"
