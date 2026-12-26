#!/bin/sh
# build.sh [OUTDIR]: GNOME Calendar for a phone (the atoll-os/gnome-calendar fork) as a Debian package, built from a
# pinned commit with Debian's own packaging of the same upstream release, against Debian sid. Runs as root INSIDE a
# debian:sid container, for the container's architecture (arm64 or amd64); see README.md. OUTDIR (./out by default)
# gets the .deb and the source tarball (the GPL asks for the corresponding source), and in OUTDIR/priel the packages of
# Priel it was built with: Priel is not in Debian, ../priel/build.sh builds them first.
# Settings: JOBS (the container's cores).
set -eu

# the fork at COMMIT: upstream 51.0 plus PATCHES.md's commits. DEBIAN is the Debian version of that upstream release,
# whose debian/ directory (sha256 DEBIAN_SHA) is used; VERSION is DEBIAN plus +b1, sid's rebuild of it, plus +atollN
URL=https://github.com/atoll-os/gnome-calendar.git
COMMIT=9cdf7593f05e7e40215cfcf6f1c5f7fbab688461
DEBIAN=51.0-1
DEBIAN_SHA=6e0f8ffd3d44f45b240f46527187eb4ba3b53cd5f74e00b986f0a352fee9414c
VERSION=51.0-1+b1+atoll5

here=$(cd "$(dirname "$0")" && pwd)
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

# Priel, in a shell of its own: its build has other settings
sh "$here/../priel/build.sh" "$out/priel"
apt-get install -y -qq --no-install-recommends "$out"/priel/libpriel-0-0_*.deb "$out"/priel/gir1.2-priel-0_*.deb \
	"$out"/priel/libpriel-0-dev_*.deb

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

# Atoll's changelog entry, and Priel: "enabled", so that a build without it fails instead of leaving the time picker
# out. 0.0.9 is the first with the style priel-touch
{
	printf 'gnome-calendar (%s) unstable; urgency=medium\n\n' "$VERSION"
	printf '  * Atoll: Calendar for a phone (atoll-os/gnome-calendar, PATCHES.md).\n'
	printf '  * A month with a dot per calendar above the list; swipe, or fold it to a week.\n'
	printf '  * An event has a page of its own; dates and times are set in sheets.\n'
	printf '  * Today and New Event at the bottom edge of a narrow window.\n'
	printf '  * The map opens for places with a space in their name.\n'
	printf '  * Times are set with the time picker of Priel, in 12 or 24 hours.\n'
	printf '  * The end of an event moves along with its start.\n'
	printf '  * One toast undoes all events, or calendars, that were removed in a row.\n'
	printf '  * The main menu is a sheet, and the search a row of its own, in a narrow window.\n'
	printf '  * Buttons are 44 px to touch; the month is short with large text.\n'
	printf '  * The title of an event has no text cursor, its close button a German name.\n\n'
	printf ' -- Pascal Garber <pascal@artandcode.studio>  %s\n\n' "$(date -u -R -d "@$sde")"
	cat debian/changelog
} > debian/changelog.new
mv debian/changelog.new debian/changelog
grep -q '^override_dh_auto_configure' debian/rules && { echo "Debian's rules changed: they configure themselves" >&2; exit 1; }
printf '\noverride_dh_auto_configure:\n\tdh_auto_configure -- -Dpriel=enabled\n' >> debian/rules
sed -i 's/^ libgweather-4-dev,$/&\n libpriel-0-dev (>= 0.0.9),/' debian/control
grep -q '^ libpriel-0-dev' debian/control || { echo "Debian's control changed: Priel is not in it" >&2; exit 1; }

# build dependencies from Debian's control file
apt-get build-dep -y -qq --no-install-recommends ./
log "build dependencies installed ($(( $(date +%s) - t0 )) s)"
s=$(date +%s)
# a session bus, and no accessibility bus: tests that open a window end when GTK warns that it finds neither
GTK_A11Y=none dbus-run-session -- dpkg-buildpackage -b -uc -us > "$W/build.txt" 2>&1 || { tail -60 "$W/build.txt" >&2; exit 1; }
log "built in $(( ($(date +%s) - s) / 60 )) min"

ls "$W"/gnome-calendar_"${VERSION}"_*.deb > /dev/null || { echo "no gnome-calendar_$VERSION deb" >&2; exit 1; }
dpkg-deb -f "$W"/gnome-calendar_"${VERSION}"_*.deb Depends | grep -q 'libpriel-0-0' ||
	{ echo "the deb does not depend on libpriel-0-0" >&2; exit 1; }
cp "$W"/gnome-calendar_"${VERSION}"_*.deb "$out/"
log "deb ($arch) in $(( ($(date +%s) - t0) / 60 )) min"
ls -l "$out"
rm -rf "$W"
