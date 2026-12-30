#!/bin/sh
# build.sh [OUTDIR]: Compass (atoll-os/compass, an app of Atoll's own) as a Debian package, built from a pinned commit.
# Runs as root INSIDE a debian:sid container; see README.md. The package is for all architectures. OUTDIR (./out by
# default) gets the .deb and the source tarball (the GPL asks for the corresponding source).
# Settings: COMPASS_URL (another place to fetch the commit from, such as a directory).
set -eu

# VERSION is the app's own, with the Debian revision that gjsify gives it
URL=${COMPASS_URL:-https://github.com/atoll-os/compass.git}
COMMIT=7fabcc17a059928431a9e74689b8166417a96de9
VERSION=0.1.1-1
# the version of package.json's @gjsify/cli
GJSIFY=0.66.5

[ "$(id -u)" = 0 ] || { echo "build.sh: run as root, in a debian:sid container" >&2; exit 1; }
mkdir -p "${1:-out}"
out=$(cd "${1:-out}" && pwd)
log() { echo "build.sh: $*"; }
t0=$(date +%s)

export DEBIAN_FRONTEND=noninteractive
# npm pulls in some 500 packages: no fsync for each file
echo force-unsafe-io > /etc/dpkg/dpkg.cfg.d/unsafe-io
apt-get update -qq
# gjsify itself runs on GJS and loads these through their typelibs
apt-get install -y -qq --no-install-recommends ca-certificates git xz-utils gettext nodejs npm gjs \
	gir1.2-gtk-4.0 gir1.2-adw-1 gir1.2-soup-3.0 gir1.2-gdkpixbuf-2.0 gir1.2-rsvg-2.0 librsvg2-common

W=$(mktemp -d /var/tmp/atoll-compass.XXXXXX)
src=$W/src
git init -q "$src"
git -C "$src" -c safe.directory='*' fetch -q --depth 1 "$URL" "$COMMIT"
git -C "$src" -c advice.detachedHead=false checkout -q FETCH_HEAD
[ "$(git -C "$src" rev-parse HEAD)" = "$COMMIT" ] || { echo "$URL: not $COMMIT" >&2; exit 1; }
sde=$(git -C "$src" log -1 --format=%ct)
git -C "$src" archive --prefix="atoll-compass-$VERSION/" HEAD | xz -T0 > "$out/atoll-compass_$VERSION.orig.tar.xz"

npm install --silent --global "@gjsify/cli@$GJSIFY"
cd "$src"
# the versions of gjsify-lock.json, each checked against its hash there
gjsify install --immutable
[ -z "$(git status --porcelain)" ] || { echo "the lock file does not fit package.json" >&2; git diff --stat >&2; exit 1; }
log "tools and dependencies installed ($(( $(date +%s) - t0 )) s)"

gjsify run check
gjsify test
SOURCE_DATE_EPOCH=$sde node scripts/package.mjs --target deb

deb=$src/ship/out/atoll-compass_${VERSION}_all.deb
[ -f "$deb" ] || { echo "no $deb: VERSION is not the app's" >&2; ls "$src/ship/out" >&2; exit 1; }
cp "$deb" "$out/"
log "deb in $(( $(date +%s) - t0 )) s"
ls -l "$out"
rm -rf "$W"
