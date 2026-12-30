#!/bin/sh
# build.sh [OUTDIR]: GNOME Settings whose Users panel changes the lock-screen PIN through Atoll's helpers (the
# atoll-os/gnome-control-center fork) as Debian packages, built from a pinned commit with Debian's own packaging of the
# same upstream release, against Debian sid. Runs as root INSIDE a debian:sid container, for the container's
# architecture (arm64 or amd64); see README.md. OUTDIR (./out by default) gets the .debs and the source tarball (the GPL
# asks for the corresponding source), and in OUTDIR/priel the packages of Priel it was built with: Priel is not in
# Debian, ../priel/build.sh builds them first.
# Settings: JOBS (the container's cores).
set -eu

# the fork's atoll-51 branch at COMMIT: upstream 51.1 plus PATCHES.md's commits. GVC is the libgnome-volume-control
# commit upstream 51.1 pins as its subprojects/gvc submodule (a git archive of the fork has no submodule); GXDP is the
# libgxdp revision of subprojects/libgxdp.wrap, which Debian's build (--wrap-mode=nodownload) cannot download. DEBIAN is the
# Debian version of that upstream release, whose debian/ directory (sha256 DEBIAN_SHA) is used; VERSION is DEBIAN plus
# +atollN without Debian's epoch (a git tag cannot hold a colon), CHANGELOG_VERSION is the same with the epoch
URL=https://github.com/atoll-os/gnome-control-center.git
COMMIT=16216408e146cbdd09152fb8d04cd10feebd2ae9
GVC_URL=https://gitlab.gnome.org/GNOME/libgnome-volume-control.git
GVC=d2442f455844e5292cb4a74ffc66ecc8d7595a9f
GXDP_URL=https://gitlab.gnome.org/GNOME/libgxdp.git
GXDP=df896e3412b749947bc6f62a91a1aac8e6b6d19b
DEBIAN=51.1-2
DEBIAN_SHA=733998db45ac52dbf1cac82fc45349148847a6a9d072e4e38fca7e8ab3a838da
VERSION=51.1-2+atoll14
CHANGELOG_VERSION=1:$VERSION

here=$(cd "$(dirname "$0")" && pwd)
[ "$(id -u)" = 0 ] || { echo "build.sh: run as root, in a debian:sid container" >&2; exit 1; }
mkdir -p "${1:-out}"
out=$(cd "${1:-out}" && pwd)
arch=$(dpkg --print-architecture)
# nocheck: the fork's own test is run by CI before (see README.md); upstream's keyboard test needs a locale and a display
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

W=$(mktemp -d /var/tmp/atoll-settings.XXXXXX)
src=$W/src
git init -q "$src"
git -C "$src" fetch -q --depth 1 "$URL" "$COMMIT"
git -C "$src" -c advice.detachedHead=false checkout -q FETCH_HEAD
[ "$(git -C "$src" rev-parse HEAD)" = "$COMMIT" ] || { echo "$URL: not $COMMIT" >&2; exit 1; }
sde=$(git -C "$src" log -1 --format=%ct)

# the subprojects the build cannot download, each at the commit 51.1 pins
subproject() { # NAME URL COMMIT
	git init -q "$W/$1.git"
	git -C "$W/$1.git" fetch -q --depth 1 "$2" "$3"
	git -C "$W/$1.git" -c advice.detachedHead=false checkout -q FETCH_HEAD
	[ "$(git -C "$W/$1.git" rev-parse HEAD)" = "$3" ] || { echo "$2: not $3" >&2; exit 1; }
	rm -rf "$src/subprojects/$1"
	mkdir -p "$src/subprojects/$1"
	git -C "$W/$1.git" archive HEAD | tar -x -C "$src/subprojects/$1"
}
subproject gvc "$GVC_URL" "$GVC"
subproject libgxdp "$GXDP_URL" "$GXDP"

# the source tarball: the commit's tree with gvc and libgxdp in it
s=$W/tar/gnome-control-center-$VERSION
mkdir -p "$s"
git -C "$src" archive HEAD | tar -x -C "$s"
for d in gvc libgxdp; do mkdir -p "$s/subprojects/$d" && cp -a "$src/subprojects/$d/." "$s/subprojects/$d/"; done
tar -C "$W/tar" --sort=name --owner=0 --group=0 --numeric-owner --mtime="@$sde" -cf - "gnome-control-center-$VERSION" |
	xz -T0 > "$out/gnome-control-center_$VERSION.orig.tar.xz"

# Debian's packaging of the same release, with its patches
curl -fsSL -o "$W/debian.tar.xz" "https://deb.debian.org/debian/pool/main/g/gnome-control-center/gnome-control-center_$DEBIAN.debian.tar.xz"
echo "$DEBIAN_SHA  $W/debian.tar.xz" | sha256sum -c -
cd "$src"
rm -rf debian
tar -xf "$W/debian.tar.xz" -C "$src"
# the tree is the fork's, not a quilt series' base: apply Debian's patches here, so a patch that clashes fails now
if [ -s debian/patches/series ]; then
	apt-get install -y -qq --no-install-recommends quilt patch
	grep -v '^#' debian/patches/series | while read -r p _; do
		[ -n "$p" ] || continue
		patch -p1 --no-backup-if-mismatch -i "debian/patches/$p" > /dev/null || { echo "Debian patch $p does not apply" >&2; exit 1; }
	done
	: > debian/patches/series
fi

# Atoll's changelog entry
{
	printf 'gnome-control-center (%s) unstable; urgency=medium\n\n' "$CHANGELOG_VERSION"
	printf '  * Atoll: the Users panel changes the lock-screen PIN or password through\n'
	printf '    atoll-set-own-password when it is installed (atoll-os/gnome-control-center,\n'
	printf '    PATCHES.md), and accepts a PIN of 4 to 12 digits.\n'
	printf '  * Atoll: the Sound panel has a row for the strength of the vibration and one\n'
	printf '    for the sound mode, both of feedbackd'"'"'s (max-haptic-strength and profile).\n'
	printf '  * Atoll: the Wi-Fi hotspot dialog has a row for the band (Automatic, 2.4 GHz,\n'
	printf '    5 GHz), which writes NetworkManager'"'"'s band on the hotspot connection.\n'
	printf '  * Atoll: the Keyboard panel has a switch for the word suggestions of the\n'
	printf '    on-screen keyboard, which writes Atoll'"'"'s shell extension schema.\n'
	printf '  * Atoll: the Sound panel has switches for the sounds of the charger and of the\n'
	printf '    lock screen, which write Atoll'"'"'s shell extension schema.\n'
	printf '  * Atoll: the Sound panel has sliders for the volume of the ringtone and of the\n'
	printf '    alarm, and its output slider is for the media volume, where WirePlumber has\n'
	printf '    a sink for each.\n'
	printf '  * Atoll: more panels fit a phone'"'"'s width: rows show their whole value, and the\n'
	printf '    dialogs of the network and mobile network panels are sheets.\n'
	printf '  * Atoll: the sound mode and the strength of the vibration come first in the\n'
	printf '    Sound panel. On a phone, Color Management and Multitasking are only in the\n'
	printf '    search.\n'
	printf '  * Atoll: on a phone the screen can blank after 15 and 30 seconds. The Screen\n'
	printf '    Lock page has a row to change the PIN or password, where\n'
	printf '    atoll-set-own-password is installed. The Displays panel has a switch for the\n'
	printf '    rotation button, which writes Atoll'"'"'s shell extension schema.\n'
	printf '  * Atoll: the Keyboard panel has switches for the auto-correction and for the\n'
	printf '    full stop two spaces make on the on-screen keyboard, which write Atoll'"'"'s\n'
	printf '    shell extension schema.\n'
	printf '  * Atoll: with large text a dialog with a button on each side of its title\n'
	printf '    leaves the title out, so the buttons fit a phone'"'"'s width.\n'
	printf '  * Atoll: in a narrow window the search is at the bottom, below the list, and\n'
	printf '    the buttons in the header bars take a finger on 44 px (with Priel).\n'
	printf '  * Atoll: in a narrow window the main menu is a sheet, and the buttons in the\n'
	printf '    header bars of the dialogs take a finger on 44 px, too (with Priel).\n'
	printf '  * Atoll: adding a printer, its driver and options, and the mouse test are\n'
	printf '    sheets in a narrow window, and fit it.\n'
	printf '  * Atoll: Notifications has a page for the emergency alerts of the mobile\n'
	printf '    network, where cellbroadcastd is installed. The rows in the choice of a\n    printer driver are high enough for a finger.\n'
	printf '  * Atoll: moving the slider for the strength of the vibration in the Sound\n'
	printf '    panel no longer ends Settings.\n'
	printf '  * Atoll: a page that another program asks for opens also while its panel is\n'
	printf '    open; the strength of the vibration is rounded.\n'
	printf '  * Debian'"'"'s patches are applied to the fork'"'"'s tree, with upstream'"'"'s gvc and libgxdp subprojects.\n\n'
	printf ' -- Pascal Garber <pascal@artandcode.studio>  %s\n\n' "$(date -u -R -d "@$sde")"
	cat debian/changelog
} > debian/changelog.new
mv debian/changelog.new debian/changelog

# Priel: "enabled", so that a build without it fails instead of leaving the larger buttons out
sed -i 's/^ libpolkit-gobject-1-dev,$/&\n libpriel-0-dev (>= 0.0.9),/' debian/control
sed -i 's/^\tdh_auto_configure -- \\$/&\n\t\t-Dpriel=enabled \\/' debian/rules
grep -q '^ libpriel-0-dev (>= 0.0.9),$' debian/control && grep -q '^		-Dpriel=enabled \\$' debian/rules ||
	{ echo "Debian's control or rules changed: Priel is not in them" >&2; exit 1; }

# build dependencies from Debian's control file
apt-get build-dep -y -qq --no-install-recommends ./
log "build dependencies installed ($(( $(date +%s) - t0 )) s)"
s=$(date +%s)
dpkg-buildpackage -b -uc -us > "$W/build.txt" 2>&1 || { tail -60 "$W/build.txt" >&2; exit 1; }
log "built in $(( ($(date +%s) - s) / 60 )) min"

ls "$W"/gnome-control-center_"${VERSION}"_*.deb > /dev/null || { echo "no gnome-control-center_$VERSION deb" >&2; exit 1; }
# the fork's code is in the deb
mkdir "$W/x"
dpkg-deb -x "$W"/gnome-control-center_"${VERSION}"_*.deb "$W/x"
grep -rlq 'atoll-set-own-password' "$W/x" || { echo "the Atoll password code is not in the deb" >&2; exit 1; }
# the version with the style for the header bars (the fork's meson.build asks for it too)
v=$(dpkg-deb -f "$W"/gnome-control-center_"${VERSION}_$arch".deb Depends | sed -n 's/.*libpriel-0-0 (>= \([^)]*\)).*/\1/p')
[ -n "$v" ] || { echo "the deb does not depend on libpriel-0-0" >&2; exit 1; }
log "gnome-control-center depends on libpriel-0-0 (>= $v)"
cp "$W"/*.deb "$out/"
log "debs ($arch) in $(( ($(date +%s) - t0) / 60 )) min"
ls -l "$out"
rm -rf "$W"
