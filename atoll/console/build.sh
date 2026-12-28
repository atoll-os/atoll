#!/bin/sh
# build.sh [OUTDIR]: GNOME Console for a phone (the atoll-os/console fork) as a Debian package, built from a
# pinned commit with Debian's own packaging of the same upstream release, against Debian sid. Runs as root INSIDE a
# debian:sid container, for the container's architecture (arm64 or amd64); see README.md. OUTDIR (./out by default)
# gets the .deb and the source tarball (the GPL asks for the corresponding source), and in OUTDIR/priel the packages of
# Priel it was built with: Priel is not in Debian, ../priel/build.sh builds them first.
# Settings: JOBS (the container's cores).
set -eu

# the fork at COMMIT: upstream 51.0 plus PATCHES.md's commits. DEBIAN is the Debian version of that upstream release,
# whose debian/ directory (sha256 DEBIAN_SHA) is used; VERSION is DEBIAN plus +atollN
URL=https://github.com/atoll-os/console.git
COMMIT=2ece199ac0d1c0bf6dbdf1a0105af443dc2a65bf
DEBIAN=51.0-2
DEBIAN_SHA=9dee83b8bf92f1dde68205146d520ac39469f5db8f083c348655f3ed6eff79dc
VERSION=51.0-2+atoll4
VTE=0.84.3-2+atoll1

[ "$(id -u)" = 0 ] || { echo "build.sh: run as root, in a debian:sid container" >&2; exit 1; }
here=$(cd "$(dirname "$0")" && pwd)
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

W=$(mktemp -d /var/tmp/atoll-console.XXXXXX)
src=$W/src
git init -q "$src"
git -C "$src" fetch -q --depth 1 "$URL" "$COMMIT"
git -C "$src" -c advice.detachedHead=false checkout -q FETCH_HEAD
[ "$(git -C "$src" rev-parse HEAD)" = "$COMMIT" ] || { echo "$URL: not $COMMIT" >&2; exit 1; }

# the source tarball: git archive of the commit
s=$W/tar/gnome-console-$VERSION
mkdir -p "$s"
git -C "$src" archive HEAD | tar -x -C "$s"
sde=$(git -C "$src" log -1 --format=%ct)
tar -C "$W/tar" --sort=name --owner=0 --group=0 --numeric-owner --mtime="@$sde" -cf - "gnome-console-$VERSION" |
	xz -T0 > "$out/gnome-console_$VERSION.orig.tar.xz"

# Debian's packaging of the same release
curl -fsSL -o "$W/debian.tar.xz" "https://deb.debian.org/debian/pool/main/g/gnome-console/gnome-console_$DEBIAN.debian.tar.xz"
echo "$DEBIAN_SHA  $W/debian.tar.xz" | sha256sum -c -
cd "$src"
rm -rf debian
tar -xf "$W/debian.tar.xz" -C "$src"
[ -z "$(cat debian/patches/series 2> /dev/null)" ] || { echo "Debian patches $DEBIAN: they may clash with ours, look" >&2; exit 1; }

# Atoll's changelog entry, and Priel: "enabled", so that a build without it fails instead of leaving the sheet out
{
	printf 'gnome-console (%s) unstable; urgency=medium\n\n' "$VERSION"
	printf '  * Atoll: Console for a phone (atoll-os/console, PATCHES.md).\n'
	printf '  * The bar is at the bottom of a phone, with buttons a finger can hit.\n'
	printf '  * A pinch changes the text size.\n'
	printf '  * A long press offers Select Text: handles, and Copy at the thumb.\n'
	printf '  * Recommends the VTE a finger can scroll (patches/vte2.91 of atoll-os/atoll).\n'
	printf '  * The main menu is a sheet of Priel in a narrow window.\n'
	printf '  * Sideways the window fits above the keyboard, and keeps its header bar,\n'
	printf '    also with large text; the menu of a long press shows all its entries.\n'
	printf '  * The search bar is 44 px to touch.\n'
	printf '  * The keyboard opens in a new tab.\n\n'
	printf ' -- Pascal Garber <pascal@artandcode.studio>  %s\n\n' "$(date -u -R -d "@$sde")"
	cat debian/changelog
} > debian/changelog.new
mv debian/changelog.new debian/changelog
sed -i 's/dh_auto_configure -- /&-Dpriel=enabled /' debian/rules
sed -i 's/^ libpcre2-dev,$/&\n libpriel-0-dev (>= 0.0.8),/' debian/control
grep -q '^ libpriel-0-dev' debian/control && grep -q -e '-Dpriel=enabled' debian/rules ||
	{ echo "Debian's control or rules changed: Priel is not in them" >&2; exit 1; }

# Atoll's VTE leaves a finger to scrolling, the menu and the pinch. Recommended, not required: Console works without it,
# and has to install where Atoll's archive is not. Fails if Debian's control file has a Recommends of its own one day
! grep -q '^Recommends:' debian/control || { echo "debian/control has a Recommends: field, look" >&2; exit 1; }
sed -i "s/^Provides:/Recommends:\n libvte-2.91-gtk4-0 (>= $VTE),\n&/" debian/control
grep -q '^ libvte-2.91-gtk4-0 (>= ' debian/control

# build dependencies from Debian's control file
apt-get build-dep -y -qq --no-install-recommends ./
log "build dependencies installed ($(( $(date +%s) - t0 )) s)"
s=$(date +%s)
dpkg-buildpackage -b -uc -us > "$W/build.txt" 2>&1 || {
	tail -60 "$W/build.txt" >&2
	for j in "$src"/obj-*/meson-logs/testlog.json; do [ ! -f "$j" ] || python3 "$here/../tools/failed-tests.py" "$j" >&2; done
	exit 1
}
log "built in $(( ($(date +%s) - s) / 60 )) min; tests: $(grep -E "^(Ok|Fail):" "$W/build.txt" | tr -s " \n" " ")"

ls "$W"/gnome-console_"${VERSION}"_*.deb > /dev/null || { echo "no gnome-console_$VERSION deb" >&2; exit 1; }
dpkg-deb -f "$W"/gnome-console_"${VERSION}"_*.deb Depends | grep -q 'libpriel-0-0' ||
	{ echo "the deb does not depend on libpriel-0-0" >&2; exit 1; }
cp "$W"/gnome-console_"${VERSION}"_*.deb "$out/"
log "deb ($arch) in $(( ($(date +%s) - t0) / 60 )) min"
ls -l "$out"
rm -rf "$W"
