#!/bin/sh
# build.sh [OUTDIR]: Vocalis, the sound recorder, for a phone (the atoll-os/vocalis fork) as a Debian package, built from
# a pinned commit against Debian sid. Debian has no Vocalis, so debian/ is here. Runs as root INSIDE a debian:sid
# container; see README.md. The package is for all architectures. OUTDIR (./out by default) gets the .deb and the source
# tarball (the GPL asks for the corresponding source), and in OUTDIR/priel the packages of Priel it was built with, for
# the container's architecture: Priel is not in Debian, ../priel/build.sh builds them first.
# Settings: JOBS (the container's cores).
set -eu

# the fork at COMMIT: upstream's main at 1fde924 (1.0.0 and translations) plus PATCHES.md's commits, with the submodule
# gi-types (TypeScript's description of the libraries). VERSION is debian/changelog's: 1.0.0, the day of upstream's
# commit, and +atollN
URL=https://github.com/atoll-os/vocalis.git
COMMIT=45f105a300ce2b74f15906eb104aeb2869bd2cca
VERSION=1.0.0+git20261226-0+atoll1
# the oldest Priel that has all of what the fork uses (ContextBin:sheet, MenuSheet)
PRIEL=0.0.9

here=$(cd "$(dirname "$0")" && pwd)
[ "$(id -u)" = 0 ] || { echo "build.sh: run as root, in a debian:sid container" >&2; exit 1; }
mkdir -p "${1:-out}"
out=$(cd "${1:-out}" && pwd)
# the fork's tests run in the build (dh_auto_test); those with a window need xvfb-run
export DEB_BUILD_OPTIONS="parallel=${JOBS:-$(nproc)}"
log() { echo "build.sh: $*"; }
t0=$(date +%s)

export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq --no-install-recommends build-essential ca-certificates git xz-utils dpkg-dev debhelper
[ "$(dpkg-parsechangelog -l "$here/debian/changelog" -S Version)" = "$VERSION" ] ||
	{ echo "debian/changelog is not at $VERSION" >&2; exit 1; }
for f in "gir1.2-priel-0 (>= $PRIEL)," "libpriel-0-dev (>= $PRIEL),"; do
	grep -qF "$f" "$here/debian/control" || { echo "debian/control lacks $f" >&2; exit 1; }
done

# Priel, in a shell of its own: its build has other settings
sh "$here/../priel/build.sh" "$out/priel"
apt-get install -y -qq --no-install-recommends "$out"/priel/libpriel-0-0_*.deb "$out"/priel/gir1.2-priel-0_*.deb \
	"$out"/priel/libpriel-0-dev_*.deb

W=$(mktemp -d /var/tmp/atoll-vocalis.XXXXXX)
src=$W/src
git init -q "$src"
git -C "$src" fetch -q --depth 1 "$URL" "$COMMIT"
git -C "$src" -c advice.detachedHead=false checkout -q FETCH_HEAD
[ "$(git -C "$src" rev-parse HEAD)" = "$COMMIT" ] || { echo "$URL: not $COMMIT" >&2; exit 1; }
git -C "$src" submodule -q update --init --depth 1 gi-types

# the source: git archive of the commit and of the submodule, which git archive leaves out, and debian/
s=$W/tar/vocalis-$VERSION
mkdir -p "$s/gi-types"
git -C "$src" archive HEAD | tar -x -C "$s"
git -C "$src/gi-types" archive HEAD | tar -x -C "$s/gi-types"
cp -r "$here/debian" "$s/debian"
sde=$(git -C "$src" log -1 --format=%ct)
tar -C "$W/tar" --sort=name --owner=0 --group=0 --numeric-owner --mtime="@$sde" -cf - "vocalis-$VERSION" |
	xz -T0 > "$out/vocalis_$VERSION.orig.tar.xz"

cd "$s"
apt-get build-dep -y -qq --no-install-recommends ./
log "build dependencies installed ($(( $(date +%s) - t0 )) s)"
b=$(date +%s)
dpkg-buildpackage -b -uc -us > "$W/build.txt" 2>&1 || { tail -80 "$W/build.txt" >&2; exit 1; }
[ "$(grep -cE '^[0-9 /]+.*(units|window) +OK' "$W/build.txt")" = 2 ] || { echo "the fork's tests did not run" >&2; exit 1; }
grep -E '^(Ok|Fail):' "$W/build.txt"
log "built in $(( $(date +%s) - b )) s"

cp "$W/tar/vocalis_${VERSION}_all.deb" "$out/"
log "deb in $(( ($(date +%s) - t0) / 60 )) min"
ls -l "$out"
rm -rf "$W"
