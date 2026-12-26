#!/bin/sh
# build.sh [OUTDIR]: GNOME Weather for a phone (the atoll-os/gnome-weather fork) as a Debian package, built from a
# pinned commit with Debian's own packaging of the same upstream release, against Debian sid. Runs as root INSIDE a
# debian:sid container; see README.md. The package is for all architectures. OUTDIR (./out by default) gets the .deb and
# the source tarball (the GPL asks for the corresponding source), and in OUTDIR/priel the packages of Priel it was built
# with, for the container's architecture: Priel is not in Debian, ../priel/build.sh builds them first.
# Settings: JOBS (the container's cores).
set -eu

# the fork at COMMIT: upstream 50.0 plus PATCHES.md's commits, with the submodule gi-types (TypeScript's description of
# the libraries). DEBIAN is the Debian version of that upstream release, whose debian/ directory (sha256 DEBIAN_SHA) is
# used; VERSION is DEBIAN plus +atollN
URL=https://github.com/atoll-os/gnome-weather.git
COMMIT=d7e9562e71f58716e12d8a452ca1bb031b3fbd02
DEBIAN=50.0-3
DEBIAN_SHA=7ce70a7a828fcfdaf3df4a52362d383814dbc7ac76184dc88aec9998a7c1cade
VERSION=50.0-3+atoll5
# the oldest Priel that has all of what the fork uses (AdaptivePane:initial-focus)
PRIEL=0.0.9

here=$(cd "$(dirname "$0")" && pwd)
[ "$(id -u)" = 0 ] || { echo "build.sh: run as root, in a debian:sid container" >&2; exit 1; }
mkdir -p "${1:-out}"
out=$(cd "${1:-out}" && pwd)
# the fork's tests run in the build (dh_auto_test); those with widgets need xvfb-run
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

W=$(mktemp -d /var/tmp/atoll-weather.XXXXXX)
src=$W/src
git init -q "$src"
git -C "$src" fetch -q --depth 1 "$URL" "$COMMIT"
git -C "$src" -c advice.detachedHead=false checkout -q FETCH_HEAD
[ "$(git -C "$src" rev-parse HEAD)" = "$COMMIT" ] || { echo "$URL: not $COMMIT" >&2; exit 1; }
git -C "$src" submodule -q update --init --depth 1 gi-types

# the source tarball: git archive of the commit and of the submodule, which git archive leaves out
s=$W/tar/gnome-weather-$VERSION
mkdir -p "$s/gi-types"
git -C "$src" archive HEAD | tar -x -C "$s"
git -C "$src/gi-types" archive HEAD | tar -x -C "$s/gi-types"
sde=$(git -C "$src" log -1 --format=%ct)
tar -C "$W/tar" --sort=name --owner=0 --group=0 --numeric-owner --mtime="@$sde" -cf - "gnome-weather-$VERSION" |
	xz -T0 > "$out/gnome-weather_$VERSION.orig.tar.xz"

# Debian's packaging of the same release. Its one patch (TypeScript 6) is a commit of the fork
curl -fsSL -o "$W/debian.tar.xz" "https://deb.debian.org/debian/pool/main/g/gnome-weather/gnome-weather_$DEBIAN.debian.tar.xz"
echo "$DEBIAN_SHA  $W/debian.tar.xz" | sha256sum -c -
cd "$src"
rm -rf debian
tar -xf "$W/debian.tar.xz" -C "$src"
[ "$(cat debian/patches/series)" = fix-ts-6.patch ] || { echo "Debian patches $DEBIAN: they may clash with ours, look" >&2; exit 1; }
rm -r debian/patches

# Atoll's changelog entry, and Priel: "enabled", so that a build without it fails instead of leaving the gestures out.
# The app loads libsoup and Priel through their typelibs, which dh_gencontrol does not see
{
	printf 'gnome-weather (%s) unstable; urgency=medium\n\n' "$VERSION"
	printf '  * Atoll: Weather for a phone (atoll-os/gnome-weather, PATCHES.md).\n'
	printf '  * One page to scroll for now, the hours, the days and the details, with the\n'
	printf '    amount of rain, wind, sunrise and sunset.\n'
	printf '  * Swipe between places; they are in a sheet or a popover, where they can be\n'
	printf '    ordered, and removing one can be undone.\n'
	printf '  * Pull down to refresh.\n'
	printf '  * Without a connection it says so, instead of 0 degrees.\n'
	printf '  * The search shows a city once, without the weather station of the same name.\n'
	printf '  * The main menu is a sheet in a narrow window; buttons are 44 px to touch.\n'
	printf '  * One toast undoes all places removed in a row, short enough for large text.\n'
	printf '  * The buttons of the header bar come from Priel; German for the close button.\n\n'
	printf ' -- Pascal Garber <pascal@artandcode.studio>  %s\n\n' "$(date -u -R -d "@$sde")"
	cat debian/changelog
} > debian/changelog.new
mv debian/changelog.new debian/changelog
sed -i -e 's/^ libgweather-4-dev,$/&\n libpriel-0-dev (>= '$PRIEL'),\n libsoup-3.0-dev,\n gjs <!nocheck>,\n xauth <!nocheck>,\n xvfb <!nocheck>,/' \
	-e 's/^ gir1.2-gweather-4.0,$/&\n gir1.2-priel-0 (>= '$PRIEL'),\n gir1.2-soup-3.0,/' debian/control
sed -i 's/dh_auto_configure -- /&-Dpriel=enabled /' debian/rules
grep -qxF " libpriel-0-dev (>= $PRIEL)," debian/control && grep -qxF " gir1.2-priel-0 (>= $PRIEL)," debian/control &&
	grep -q -e '-Dpriel=enabled' debian/rules ||
	{ echo "Debian's control or rules changed: Priel is not in them" >&2; exit 1; }

# build dependencies from Debian's control file
apt-get build-dep -y -qq --no-install-recommends ./
log "build dependencies installed ($(( $(date +%s) - t0 )) s)"
s=$(date +%s)
dpkg-buildpackage -b -uc -us > "$W/build.txt" 2>&1 || { tail -60 "$W/build.txt" >&2; exit 1; }
grep -E '^[0-9 /]+.*(data|widgets|pane) +OK' "$W/build.txt" | grep -c . | grep -qx 3 ||
	{ echo "the fork's tests did not run" >&2; exit 1; }
grep -E '^(Ok|Fail):' "$W/build.txt"
log "built in $(( $(date +%s) - s )) s"

deb=$W/gnome-weather_${VERSION}_all.deb
# Priel comes in at run time, so nothing but this version keeps an older one out
dpkg-deb -f "$deb" Depends | grep -qF "gir1.2-priel-0 (>= $PRIEL)" ||
	{ echo "the deb does not depend on gir1.2-priel-0 (>= $PRIEL)" >&2; exit 1; }
cp "$deb" "$out/"
log "deb in $(( ($(date +%s) - t0) / 60 )) min"
ls -l "$out"
rm -rf "$W"
