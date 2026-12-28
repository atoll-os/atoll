#!/bin/sh
# build.sh [OUTDIR]: GNOME Calls (the atoll-os/calls fork) as a Debian package,
# built from a pinned commit with Debian's own packaging of the same upstream release, against Debian sid. Runs as root
# INSIDE a debian:sid container, for the container's architecture (arm64 or amd64); see README.md. OUTDIR (./out by
# default) gets the .deb and the source tarball (the GPL asks for the corresponding source), and in OUTDIR/priel the
# packages of Priel it was built with: Priel is not in Debian, ../priel/build.sh builds them first.
# Settings: JOBS (the container's cores).
set -eu

# the fork's atoll-51 branch at COMMIT: upstream 51.1 plus PATCHES.md's commits (the call window's own app ID, the
# emergency numbers, a call window and a history made for a phone, and a libcall-ui wrap that points to
# atoll-os/libcall-ui, whose WirePlumber audio handler is what the speaker button needs on the 6T). DEBIAN is the
# Debian version of that upstream release, whose debian/ directory (sha256 DEBIAN_SHA) is used; VERSION is
# DEBIAN plus +b1, sid's rebuild of it, plus +atollN
URL=https://github.com/atoll-os/calls.git
COMMIT=6caa7f6ea41679e10871768301a646f21dbe840a
DEBIAN=51.1-1
DEBIAN_SHA=ebfe915ed093c917f70b5dbb8bf3cb7a41664ed98d109b900c48bf73dcefe6f9
VERSION=51.1-1+b1+atoll14

here=$(cd "$(dirname "$0")" && pwd)
[ "$(id -u)" = 0 ] || { echo "build.sh: run as root, in a debian:sid container" >&2; exit 1; }
mkdir -p "${1:-out}"
out=$(cd "${1:-out}" && pwd)
arch=$(dpkg --print-architecture)
# the fork's tests run in the build (dh_auto_test, which brings its own display), but for the two Debian leaves out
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

W=$(mktemp -d /var/tmp/atoll-calls.XXXXXX)
src=$W/src
git init -q "$src"
git -C "$src" fetch -q --depth 1 "$URL" "$COMMIT"
git -C "$src" -c advice.detachedHead=false checkout -q FETCH_HEAD
[ "$(git -C "$src" rev-parse HEAD)" = "$COMMIT" ] || { echo "$URL: not $COMMIT" >&2; exit 1; }

# upstream builds libcall-ui as a meson wrap-git subproject, and the build has no network (--wrap-mode=nodownload):
# fetch the wrap's pinned revision into subprojects/ here, so the source tarball carries it too
wrap=$src/subprojects/libcall-ui.wrap
wurl=$(sed -n 's/^url=//p' "$wrap")
wrev=$(sed -n 's/^revision=//p' "$wrap")
git init -q "$W/libcall-ui"
git -C "$W/libcall-ui" fetch -q --depth 1 "$wurl" "$wrev"
git -C "$W/libcall-ui" -c advice.detachedHead=false checkout -q FETCH_HEAD
[ "$(git -C "$W/libcall-ui" rev-parse HEAD)" = "$wrev" ] || { echo "$wurl: not $wrev" >&2; exit 1; }

# the source tarball: git archive of the commit
s=$W/tar/gnome-calls-$VERSION
mkdir -p "$s"
git -C "$src" archive HEAD | tar -x -C "$s"
mkdir "$s/subprojects/libcall-ui"
git -C "$W/libcall-ui" archive HEAD | tar -x -C "$s/subprojects/libcall-ui"
sde=$(git -C "$src" log -1 --format=%ct)
tar -C "$W/tar" --sort=name --owner=0 --group=0 --numeric-owner --mtime="@$sde" -cf - "gnome-calls-$VERSION" |
	xz -T0 > "$out/gnome-calls_$VERSION.orig.tar.xz"

# Debian's packaging of the same release
curl -fsSL -o "$W/debian.tar.xz" "https://deb.debian.org/debian/pool/main/g/gnome-calls/gnome-calls_$DEBIAN.debian.tar.xz"
echo "$DEBIAN_SHA  $W/debian.tar.xz" | sha256sum -c -
cd "$src"
rm -rf debian
cp -r "$s/subprojects/libcall-ui" subprojects/libcall-ui
rm -rf subprojects/libcall-ui/.git
tar -xf "$W/debian.tar.xz" -C "$src"
# Debian's patches (tests disabled) stay: dpkg-buildpackage applies them as quilt patches; check now that they do
# apply on the fork, so a clash fails here and not in the middle of the build
[ -s debian/patches/series ] || { echo "Debian $DEBIAN has no patch series: build.sh is out of date" >&2; exit 1; }
while read -r p; do
	patch -p1 --dry-run -s < "debian/patches/$p" || { echo "Debian patch $p does not apply on $COMMIT" >&2; exit 1; }
done < debian/patches/series

# Atoll's changelog entry, and Priel: "enabled", so that a build without it fails instead of leaving the swipes out.
# Before 0.0.3 a swipe could act on another row than the one that was swiped
{
	printf 'gnome-calls (%s) unstable; urgency=medium\n\n' "$VERSION"
	printf '  * Built from the atoll-os/calls fork (PATCHES.md), with libcall-ui from\n'
	printf '    atoll-os/libcall-ui: the speaker button switches the card profile\n'
	printf '    through WirePlumber (Debian sid has 0.5.21) where it routes calls.\n'
	printf '  * The call window has an app ID of its own (org.gnome.Calls.CallWindow),\n'
	printf '    which atoll-mobile-shell +atoll15 shows over the lock screen; every\n'
	printf '    emergency number that is listed over D-Bus can be dialled.\n'
	printf '  * A headset that connects during a call on the loudspeaker keeps the\n'
	printf '    output when the call ends.\n'
	printf '  * A number that was copied with invisible text direction marks is shown\n'
	printf '    and dialled with its "+"; what cannot be dialled gets a message.\n'
	printf '  * The call window fits a phone, also with large text: slide to answer,\n'
	printf '    and the button to hang up is always there.\n'
	printf '  * A second call can be answered. It vibrates during a call and rings\n'
	printf '    when the first one is over.\n'
	printf '  * The history has one row for the calls of a number and shows missed\n'
	printf '    calls on their own. Swipe a row to write a message or to delete, or\n'
	printf '    long press for a menu; deleting can be undone. No swipe calls.\n'
	printf '  * The dial pad is at the thumb and suggests contacts.\n'
	printf '  * Contacts are listed by letter with favorites first; search names and\n'
	printf '    numbers at the bottom edge, and tap a letter to jump.\n'
	printf '  * Recent shows how many calls you have missed.\n'
	printf '  * The details of a call have Message, Copy Number and Add Contact.\n'
	printf '  * A finger that slides over a call button in a list no longer calls.\n'
	printf '  * The main menu is a sheet in a narrow window, and the buttons at the top\n'
	printf '    are 44 px to touch.\n'
	printf '  * One toast undoes all deletions in a row; nothing is gone before it is.\n'
	printf '  * A call right after the start is in the history once.\n'
	printf '  * Contacts look as in the app Contacts, and the details have a title.\n'
	printf '  * The buttons at the top stay 44 px to touch after the phone was turned.\n'
	printf '  * The close button of a dialog has a German name.\n'
	printf '  * With large text nothing is cut on a phone, in German too; a message\n'
	printf '    that is too long for one line has several.\n'
	printf '  * The button that calls a VoIP address does not call when swiped over.\n'
	printf '  * On a phone'\''s side all keys of the dial pad are visible, in a call too.\n'
	printf '  * The history scrolls more smoothly and no longer stands still when it\n'
	printf '    opens; pictures load in the background.\n'
	printf '  * A number gets its name at once, also when the modem says later in\n'
	printf '    which country it is.\n\n'
	printf ' -- Pascal Garber <pascal@artandcode.studio>  %s\n\n' "$(date -u -R -d "@$sde")"
	cat debian/changelog
} > debian/changelog.new
mv debian/changelog.new debian/changelog
sed -i 's/^ libpeas-2-dev,$/&\n libpriel-0-dev (>= 0.0.9),/' debian/control
sed -i 's/dh_auto_configure -- /&-Dpriel=enabled /' debian/rules
grep -q '^ libpriel-0-dev' debian/control && grep -q -e '-Dpriel=enabled' debian/rules ||
	{ echo "Debian's control or rules changed: Priel is not in them" >&2; exit 1; }

# build dependencies from Debian's control file
apt-get build-dep -y -qq --no-install-recommends ./
# Debian's control does not know libcall-ui's optional WirePlumber handler (meson feature "wireplumber", auto): without
# the header package libcall-ui is built with callaudiod alone, and the speaker button moves nothing on the 6T
apt-get install -y -qq --no-install-recommends libwireplumber-0.5-dev
log "build dependencies installed ($(( $(date +%s) - t0 )) s)"
s=$(date +%s)
# cairo: a builder has no GPU, and GL would compile its shaders on the processor in every test
GSK_RENDERER=cairo GDK_BACKEND=x11 GTK_A11Y=none dbus-run-session -- dpkg-buildpackage -b -uc -us \
	> "$W/build.txt" 2>&1 || {
	tail -60 "$W/build.txt"
	# meson prints the tests as they end, so a failed one is far up: its own output once more, from meson's log
	for t in "$src"/obj-*/meson-logs/testlog.json; do
		[ ! -f "$t" ] || python3 -I "$here/../tools/failed-tests.py" "$t"
	done
	exit 1
} >&2
grep -E '^(Ok|Fail):' "$W/build.txt" || { echo "the fork's tests did not run" >&2; exit 1; }
log "built in $(( ($(date +%s) - s) / 60 )) min"

ls "$W"/gnome-calls_"${VERSION}"_*.deb > /dev/null || { echo "no gnome-calls_$VERSION deb" >&2; exit 1; }
# the build has to have the WirePlumber handler, whatever the auto feature found: the binary links WirePlumber (libcall-ui
# is a static library in it) and the package depends on it
deb=$(ls "$W"/gnome-calls_"${VERSION}"_*.deb)
dpkg-deb --fsys-tarfile "$deb" | tar -x -C "$W" ./usr/bin/gnome-calls
readelf -d "$W/usr/bin/gnome-calls" | grep -q 'libwireplumber-0.5.so' || { echo "gnome-calls is not linked to libwireplumber: libcall-ui was built without the WirePlumber handler" >&2; exit 1; }
dpkg-deb -f "$deb" Depends | grep -q 'libwireplumber-0.5-0' || { echo "gnome-calls does not depend on libwireplumber-0.5-0" >&2; exit 1; }
log "gnome-calls links libwireplumber and depends on it"
# the same for Priel, in the version that has the sheet with the letters
readelf -d "$W/usr/bin/gnome-calls" | grep -q 'libpriel-0.so' || { echo "gnome-calls is not linked to libpriel-0" >&2; exit 1; }
v=$(dpkg-deb -f "$deb" Depends | sed -n 's/.*libpriel-0-0 (>= \([^)]*\)).*/\1/p')
[ -n "$v" ] && dpkg --compare-versions "$v" ge 0.0.9 || { echo "gnome-calls does not depend on libpriel-0-0 (>= 0.0.9): '$v'" >&2; exit 1; }
log "gnome-calls links libpriel-0 and depends on libpriel-0-0 (>= $v)"
cp "$deb" "$out/"
log "deb ($arch) in $(( ($(date +%s) - t0) / 60 )) min"
ls -l "$out"
rm -rf "$W"
