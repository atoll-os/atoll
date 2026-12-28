#!/bin/sh
# build.sh [OUTDIR]: GNOME Clocks with alarms that wake the phone (the atoll-os/gnome-clocks fork) as a Debian package,
# built from a pinned commit with Debian's own packaging of the same upstream release, against Debian sid. Runs as root
# INSIDE a debian:sid container, for the container's architecture (arm64 or amd64); see README.md. OUTDIR (./out by
# default) gets the .deb and the source tarball (the GPL asks for the corresponding source), and in OUTDIR/priel the
# packages of Priel it was built with: Priel is not in Debian, ../priel/build.sh builds them first.
# Settings: JOBS (the container's cores).
set -eu

# the fork's atoll-51 branch at COMMIT: upstream 51.0 plus PATCHES.md's commits. DEBIAN is the Debian version of that
# upstream release, whose debian/ directory (sha256 DEBIAN_SHA) is used; VERSION is DEBIAN plus +atollN
URL=https://github.com/atoll-os/gnome-clocks.git
COMMIT=1e65d6f29e0b617ed8b15872146635f7f82790f3
DEBIAN=51.0-1
DEBIAN_SHA=f4a97ee74faef93013a41ba4a65dd47e304a348b9cee7af28efb2604804ae245
VERSION=51.0-1+atoll11

here=$(cd "$(dirname "$0")" && pwd)
[ "$(id -u)" = 0 ] || { echo "build.sh: run as root, in a debian:sid container" >&2; exit 1; }
mkdir -p "${1:-out}"
out=$(cd "${1:-out}" && pwd)
arch=$(dpkg --print-architecture)
# nocheck: the tests need a session bus; CI runs the fork's own meson test before (see README.md)
export DEB_BUILD_OPTIONS="parallel=${JOBS:-$(nproc)} nocheck"
log() { echo "build.sh: $*"; }
t0=$(date +%s)

export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq --no-install-recommends build-essential ca-certificates git curl xz-utils dpkg-dev debhelper

# Priel, in a shell of its own: its build has other settings
sh "$here/../priel/build.sh" "$out/priel"
apt-get install -y -qq --no-install-recommends "$out"/priel/libpriel-0-0_*.deb "$out"/priel/gir1.2-priel-0_*.deb \
	"$out"/priel/libpriel-0-dev_*.deb

W=$(mktemp -d /var/tmp/atoll-clocks.XXXXXX)
src=$W/src
git init -q "$src"
git -C "$src" fetch -q --depth 1 "$URL" "$COMMIT"
git -C "$src" -c advice.detachedHead=false checkout -q FETCH_HEAD
[ "$(git -C "$src" rev-parse HEAD)" = "$COMMIT" ] || { echo "$URL: not $COMMIT" >&2; exit 1; }

# the source tarball: git archive of the commit
s=$W/tar/gnome-clocks-$VERSION
mkdir -p "$s"
git -C "$src" archive HEAD | tar -x -C "$s"
sde=$(git -C "$src" log -1 --format=%ct)
tar -C "$W/tar" --sort=name --owner=0 --group=0 --numeric-owner --mtime="@$sde" -cf - "gnome-clocks-$VERSION" |
	xz -T0 > "$out/gnome-clocks_$VERSION.orig.tar.xz"

# Debian's packaging of the same release
curl -fsSL -o "$W/debian.tar.xz" "https://deb.debian.org/debian/pool/main/g/gnome-clocks/gnome-clocks_$DEBIAN.debian.tar.xz"
echo "$DEBIAN_SHA  $W/debian.tar.xz" | sha256sum -c -
cd "$src"
rm -rf debian
tar -xf "$W/debian.tar.xz" -C "$src"
[ -z "$(ls debian/patches 2> /dev/null)" ] || { echo "Debian patches $DEBIAN: they may clash with ours, look" >&2; exit 1; }

# Atoll's changelog entry, the autostart entry on (see PATCHES.md), and Priel: "enabled", so that a build without it
# fails instead of leaving the gestures out. 0.0.3 is the first with bindings for Vala
{
	printf 'gnome-clocks (%s) unstable; urgency=medium\n\n' "$VERSION"
	printf '  * Atoll: alarms wake the phone through vibeos.Wakeup (atoll-os/gnome-clocks, PATCHES.md).\n'
	printf '  * Install the XDG autostart entry that keeps Clocks in the background for alarms.\n'
	printf '  * An alarm stored without repeat days no longer trips an assertion.\n'
	printf '  * Alarms set from outside while Clocks runs are kept.\n'
	printf '  * A running timer keeps counting across suspend and wakes the phone.\n'
	printf '  * An alarm rings with the sound chosen for it, not with the default one.\n'
	printf '  * Alarms and timers say the media role Alarm.\n'
	printf '  * What rings has a window of its own with large buttons; a timer rings until stopped.\n'
	printf '  * Clocks fits a phone, also with large text; deleting can be undone.\n'
	printf '  * An alarm whose time passed before Undo does not ring late.\n'
	printf '  * Swipe an alarm, a location or a timer to delete it, or long press for a menu.\n'
	printf '  * The main menu is a sheet in a narrow window; buttons are 44 px to touch.\n'
	printf '  * Cancel and Save are at the top of the dialogs; Back closes the one for a place.\n'
	printf '  * The preview of an alarm sound ends when its page or Clocks is left, and after 10 seconds at most.\n\n'
	printf ' -- Pascal Garber <pascal@artandcode.studio>  %s\n\n' "$(date -u -R -d "@$sde")"
	cat debian/changelog
} > debian/changelog.new
mv debian/changelog.new debian/changelog
printf '\noverride_dh_auto_configure:\n\tdh_auto_configure -- -Dautostart=true -Dpriel=enabled\n' >> debian/rules
echo etc/xdg/autostart >> debian/gnome-clocks.install
sed -i 's/^ libgweather-4-dev,$/&\n libpriel-0-dev (>= 0.0.9),/' debian/control
grep -q '^ libpriel-0-dev' debian/control || { echo "Debian's control changed: Priel is not in it" >&2; exit 1; }

# build dependencies from Debian's control file
apt-get build-dep -y -qq --no-install-recommends ./
log "build dependencies installed ($(( $(date +%s) - t0 )) s)"
s=$(date +%s)
dpkg-buildpackage -b -uc -us > "$W/build.txt" 2>&1 || { tail -60 "$W/build.txt" >&2; exit 1; }
log "built in $(( ($(date +%s) - s) / 60 )) min"

ls "$W"/gnome-clocks_"${VERSION}"_*.deb > /dev/null || { echo "no gnome-clocks_$VERSION deb" >&2; exit 1; }
dpkg-deb -c "$W"/gnome-clocks_"${VERSION}"_*.deb | grep -q 'etc/xdg/autostart/org.gnome.clocks.autostart.desktop' ||
	{ echo "the autostart entry is not in the deb" >&2; exit 1; }
dpkg-deb -f "$W"/gnome-clocks_"${VERSION}"_*.deb Depends | grep -q 'libpriel-0-0' ||
	{ echo "the deb does not depend on libpriel-0-0" >&2; exit 1; }
cp "$W"/gnome-clocks_"${VERSION}"_*.deb "$out/"
log "deb ($arch) in $(( ($(date +%s) - t0) / 60 )) min"
ls -l "$out"
rm -rf "$W"
