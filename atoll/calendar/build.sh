#!/bin/sh
# build.sh [OUTDIR]: GNOME Calendar for a phone (the atoll-os/gnome-calendar fork) as a Debian package, built from a
# pinned commit with Debian's own packaging of the same upstream release, against Debian sid. Runs as root INSIDE a
# debian:sid container, for the container's architecture (arm64 or amd64); see README.md. OUTDIR (./out by default)
# gets the .deb and the source tarball (the GPL asks for the corresponding source).
# Settings: JOBS (the container's cores).
set -eu

# the fork at COMMIT: upstream 51.0 plus PATCHES.md's commits. DEBIAN is the Debian version of that upstream release,
# whose debian/ directory (sha256 DEBIAN_SHA) is used; VERSION is DEBIAN plus +atollN
URL=https://github.com/atoll-os/gnome-calendar.git
COMMIT=18633a2a29ee1935a5266c8f7a3438b2519efa40
DEBIAN=51.0-1
DEBIAN_SHA=6e0f8ffd3d44f45b240f46527187eb4ba3b53cd5f74e00b986f0a352fee9414c
VERSION=51.0-1+atoll1

[ "$(id -u)" = 0 ] || { echo "build.sh: run as root, in a debian:sid container" >&2; exit 1; }
mkdir -p "${1:-out}"
out=$(cd "${1:-out}" && pwd)
arch=$(dpkg --print-architecture)
# the fork's tests run in the build (dh_auto_test), under Xvfb as in Debian's rules
export DEB_BUILD_OPTIONS="parallel=${JOBS:-$(nproc)}"
log() { echo "build.sh: $*"; }
t0=$(date +%s)

export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq --no-install-recommends build-essential ca-certificates git curl xz-utils dpkg-dev debhelper

W=$(mktemp -d /var/tmp/atoll-calendar.XXXXXX)
src=$W/src
git init -q "$src"
git -C "$src" fetch -q --depth 1 "$URL" "$COMMIT"
git -C "$src" -c advice.detachedHead=false checkout -q FETCH_HEAD
[ "$(git -C "$src" rev-parse HEAD)" = "$COMMIT" ] || { echo "$URL: not $COMMIT" >&2; exit 1; }

# the source tarball: git archive of the commit
s=$W/tar/gnome-calendar-$VERSION
mkdir -p "$s"
git -C "$src" archive HEAD | tar -x -C "$s"
sde=$(git -C "$src" log -1 --format=%ct)
tar -C "$W/tar" --sort=name --owner=0 --group=0 --numeric-owner --mtime="@$sde" -cf - "gnome-calendar-$VERSION" |
	xz -T0 > "$out/gnome-calendar_$VERSION.orig.tar.xz"

# Debian's packaging of the same release
curl -fsSL -o "$W/debian.tar.xz" "https://deb.debian.org/debian/pool/main/g/gnome-calendar/gnome-calendar_$DEBIAN.debian.tar.xz"
echo "$DEBIAN_SHA  $W/debian.tar.xz" | sha256sum -c -
cd "$src"
rm -rf debian
tar -xf "$W/debian.tar.xz" -C "$src"
[ -z "$(cat debian/patches/series 2> /dev/null)" ] || { echo "Debian patches $DEBIAN: they may clash with ours, look" >&2; exit 1; }

# Atoll's changelog entry
{
	printf 'gnome-calendar (%s) unstable; urgency=medium\n\n' "$VERSION"
	printf '  * Atoll: Calendar for a phone (atoll-os/gnome-calendar, PATCHES.md).\n'
	printf '  * A month with a dot per calendar above the list; swipe, or fold it to a week.\n'
	printf '  * An event has a page of its own; dates and times are set in sheets.\n'
	printf '  * Today and New Event at the bottom edge of a narrow window.\n'
	printf '  * The map opens for places with a space in their name.\n\n'
	printf ' -- Pascal Garber <pascal@artandcode.studio>  %s\n\n' "$(date -u -R -d "@$sde")"
	cat debian/changelog
} > debian/changelog.new
mv debian/changelog.new debian/changelog

# build dependencies from Debian's control file
apt-get build-dep -y -qq --no-install-recommends ./
log "build dependencies installed ($(( $(date +%s) - t0 )) s)"
s=$(date +%s)
dpkg-buildpackage -b -uc -us > "$W/build.txt" 2>&1 || { tail -60 "$W/build.txt" >&2; exit 1; }
log "built in $(( ($(date +%s) - s) / 60 )) min"

ls "$W"/gnome-calendar_"${VERSION}"_*.deb > /dev/null || { echo "no gnome-calendar_$VERSION deb" >&2; exit 1; }
cp "$W"/gnome-calendar_"${VERSION}"_*.deb "$out/"
log "deb ($arch) in $(( ($(date +%s) - t0) / 60 )) min"
ls -l "$out"
rm -rf "$W"
