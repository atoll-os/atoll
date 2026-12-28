#!/bin/sh
# build.sh [OUTDIR]: GNOME Maps for a phone and the car (the atoll-os/gnome-maps fork) as a Debian package, built from a
# pinned commit with Debian's own packaging of the same upstream release, against Debian sid. Runs as root INSIDE a
# debian:sid container, for the container's architecture (arm64 or amd64); see README.md. OUTDIR (./out by default) gets
# the .deb and the source tarball (the GPL asks for the corresponding source), and in OUTDIR/priel the packages of Priel
# it was built with: Priel is not in Debian, ../priel/build.sh builds them first.
# Settings: JOBS (the container's cores).
set -eu

# the fork's atoll-51 branch at COMMIT: upstream 51.2 plus PATCHES.md's commits. DEBIAN is the Debian version of that
# upstream release, whose debian/ directory (sha256 DEBIAN_SHA) is used; VERSION is DEBIAN plus +atollN
URL=https://github.com/atoll-os/gnome-maps.git
COMMIT=3f8649f7f60a2ea5ca9b30c8b5f1e80e063f067b
DEBIAN=51.2-1
DEBIAN_SHA=119a39f083682f6193aff8cd199433d582804d0e1c7a1ea80de30f1eee44d5a0
VERSION=51.2-1+atoll5
# the oldest Priel the fork's meson.build accepts
PRIEL=0.0.9

here=$(cd "$(dirname "$0")" && pwd)
[ "$(id -u)" = 0 ] || { echo "build.sh: run as root, in a debian:sid container" >&2; exit 1; }
mkdir -p "${1:-out}"
out=$(cd "${1:-out}" && pwd)
arch=$(dpkg --print-architecture)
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

W=$(mktemp -d /var/tmp/atoll-maps.XXXXXX)
src=$W/src
git init -q "$src"
git -C "$src" fetch -q --depth 1 "$URL" "$COMMIT"
git -C "$src" -c advice.detachedHead=false checkout -q FETCH_HEAD
[ "$(git -C "$src" rev-parse HEAD)" = "$COMMIT" ] || { echo "$URL: not $COMMIT" >&2; exit 1; }

# the source tarball: git archive of the commit
s=$W/tar/gnome-maps-$VERSION
mkdir -p "$s"
git -C "$src" archive HEAD | tar -x -C "$s"
sde=$(git -C "$src" log -1 --format=%ct)
tar -C "$W/tar" --sort=name --owner=0 --group=0 --numeric-owner --mtime="@$sde" -cf - "gnome-maps-$VERSION" |
	xz -T0 > "$out/gnome-maps_$VERSION.orig.tar.xz"

# Debian's packaging of the same release
curl -fsSL -o "$W/debian.tar.xz" "https://deb.debian.org/debian/pool/main/g/gnome-maps/gnome-maps_$DEBIAN.debian.tar.xz"
echo "$DEBIAN_SHA  $W/debian.tar.xz" | sha256sum -c -
cd "$src"
rm -rf debian
tar -xf "$W/debian.tar.xz" -C "$src"
[ -z "$(ls debian/patches 2> /dev/null)" ] || { echo "Debian patches $DEBIAN: they may clash with ours, look" >&2; exit 1; }

# Atoll's changelog entry, what the fork's window tests need, espeak-ng, which only speaks the directions, and Priel:
# "enabled", so that a build without it fails instead of leaving the sheets out. Maps loads Priel through its typelib,
# which dh_girepository does not see
{
	printf 'gnome-maps (%s) unstable; urgency=medium\n\n' "$VERSION"
	printf '  * Atoll: Maps for a phone (atoll-os/gnome-maps, PATCHES.md).\n'
	printf '  * A place or a route is a sheet with three heights beside the map, which\n'
	printf '    stays usable.\n'
	printf '  * A phone on its side has the sidebar or the next turn beside the map.\n'
	printf '  * The search and the buttons are at the bottom, in reach of a thumb. It\n'
	printf '    suggests favorites and the last places.\n'
	printf '  * Menus are sheets on a narrow window, with Priel.\n'
	printf '  * Navigation with directions, from upstream merge request 651.\n'
	printf '  * A swipe down closes a place; the buttons in the dialogs are 44 px to touch\n'
	printf '    in a narrow window, and the dialogs fit in 360 px.\n'
	printf '  * A deleted route, layer or downloaded map can be brought back.\n'
	printf '  * The route planner for bus and train and the dialog to edit a place fit in\n'
	printf '    360 px, also with large text.\n\n'
	printf ' -- Pascal Garber <pascal@artandcode.studio>  %s\n\n' "$(date -u -R -d "@$sde")"
	cat debian/changelog
} > debian/changelog.new
mv debian/changelog.new debian/changelog
sed -i -e 's/^ meson,$/&\n dbus-daemon <!nocheck>,\n fonts-adwaita-sans <!nocheck>,\n xauth <!nocheck>,\n xvfb <!nocheck>,/' \
	-e 's/^ libportal-dev,$/&\n libpriel-0-dev (>= '$PRIEL'),/' \
	-e 's/^ gir1.2-pango-1.0,$/&\n gir1.2-priel-0 (>= '$PRIEL'),/' \
	-e 's/^ fonts-adwaita-sans,$/ espeak-ng,\n&/' debian/control
grep -q '^ xvfb <!nocheck>,$' debian/control && grep -q '^ espeak-ng,$' debian/control ||
	{ echo "Debian's control changed: the tests' tools or espeak-ng are not in it" >&2; exit 1; }
grep -qxF " libpriel-0-dev (>= $PRIEL)," debian/control && grep -qxF " gir1.2-priel-0 (>= $PRIEL)," debian/control ||
	{ echo "Debian's control changed: Priel is not in it" >&2; exit 1; }
! grep -q dh_auto_configure debian/rules || { echo "Debian's rules changed: they configure now, look" >&2; exit 1; }
printf '\noverride_dh_auto_configure:\n\tdh_auto_configure -- -Dpriel=enabled\n' >> debian/rules

# build dependencies from Debian's control file
apt-get build-dep -y -qq --no-install-recommends ./
log "build dependencies installed ($(( $(date +%s) - t0 )) s)"
s=$(date +%s)
dpkg-buildpackage -b -uc -us > "$W/build.txt" 2>&1 || { tail -60 "$W/build.txt" >&2; exit 1; }
grep -E '^[0-9 /]+.*(lowWindow|narrowSearch|narrowWindow|navigation|navigator|sheet|wideWindow|width)Test( de)? +OK' "$W/build.txt" | grep -c . |
	grep -qx 9 || { grep -E '^[0-9 /]+' "$W/build.txt" >&2; echo "the fork's window tests did not run" >&2; exit 1; }
grep -E '^(Ok|Fail):' "$W/build.txt"
log "built in $(( $(date +%s) - s )) s"

deb=$W/gnome-maps_${VERSION}_$arch.deb
# Priel comes in at run time, so nothing but this version keeps an older one out
dpkg-deb -f "$deb" Depends | grep -qF "gir1.2-priel-0 (>= $PRIEL)" ||
	{ echo "the deb does not depend on gir1.2-priel-0 (>= $PRIEL)" >&2; exit 1; }
cp "$deb" "$out/"
log "deb ($arch) in $(( ($(date +%s) - t0) / 60 )) min"
ls -l "$out"
rm -rf "$W"
