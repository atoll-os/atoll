#!/bin/sh
# build.sh [OUTDIR]: GNOME Contacts for a phone (the atoll-os/gnome-contacts fork) as a Debian package, built from a
# pinned commit with Debian's own packaging of the same upstream release, against Debian sid. Runs as root INSIDE a
# debian:sid container, for the container's architecture (arm64 or amd64); see README.md. OUTDIR (./out by default)
# gets the .deb and the source tarball (the GPL asks for the corresponding source), and in OUTDIR/priel the packages of
# Priel it was built with: Priel is not in Debian, ../priel/build.sh builds them first.
# Settings: JOBS (the container's cores).
set -eu

# the fork at COMMIT: upstream 51.0 plus PATCHES.md's commits. DEBIAN is the Debian version of that upstream release,
# whose debian/ directory (sha256 DEBIAN_SHA) is used; VERSION is DEBIAN plus +b1, sid's rebuild of it, plus +atollN
URL=https://github.com/atoll-os/gnome-contacts.git
COMMIT=69fb47cc139787bfe7f328e94019bbd3eb13289d
DEBIAN=51.0-1
DEBIAN_SHA=0d4d9daabe13363bde750410ca1d8b267f79739ab9977564a6c86bae2162de33
VERSION=51.0-1+b1+atoll7

here=$(cd "$(dirname "$0")" && pwd)
[ "$(id -u)" = 0 ] || { echo "build.sh: run as root, in a debian:sid container" >&2; exit 1; }
mkdir -p "${1:-out}"
out=$(cd "${1:-out}" && pwd)
arch=$(dpkg --print-architecture)
# the fork's tests run in the build (dh_auto_test); those with widgets need the display of xvfb-run
export DEB_BUILD_OPTIONS="parallel=${JOBS:-$(nproc)}"
log() { echo "build.sh: $*"; }
t0=$(date +%s)

export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq --no-install-recommends build-essential ca-certificates git curl xz-utils dpkg-dev debhelper \
	xvfb xauth

# Priel, in a shell of its own: its build has other settings
sh "$here/../priel/build.sh" "$out/priel"
apt-get install -y -qq --no-install-recommends "$out"/priel/libpriel-0-0_*.deb "$out"/priel/gir1.2-priel-0_*.deb \
	"$out"/priel/libpriel-0-dev_*.deb

W=$(mktemp -d /var/tmp/atoll-contacts.XXXXXX)
src=$W/src
git init -q "$src"
git -C "$src" fetch -q --depth 1 "$URL" "$COMMIT"
git -C "$src" -c advice.detachedHead=false checkout -q FETCH_HEAD
[ "$(git -C "$src" rev-parse HEAD)" = "$COMMIT" ] || { echo "$URL: not $COMMIT" >&2; exit 1; }

# the source tarball: git archive of the commit
s=$W/tar/gnome-contacts-$VERSION
mkdir -p "$s"
git -C "$src" archive HEAD | tar -x -C "$s"
sde=$(git -C "$src" log -1 --format=%ct)
tar -C "$W/tar" --sort=name --owner=0 --group=0 --numeric-owner --mtime="@$sde" -cf - "gnome-contacts-$VERSION" |
	xz -T0 > "$out/gnome-contacts_$VERSION.orig.tar.xz"

# Debian's packaging of the same release
curl -fsSL -o "$W/debian.tar.xz" "https://deb.debian.org/debian/pool/main/g/gnome-contacts/gnome-contacts_$DEBIAN.debian.tar.xz"
echo "$DEBIAN_SHA  $W/debian.tar.xz" | sha256sum -c -
cd "$src"
rm -rf debian
tar -xf "$W/debian.tar.xz" -C "$src"
[ -z "$(cat debian/patches/series 2> /dev/null)" ] || { echo "Debian patches $DEBIAN: they may clash with ours, look" >&2; exit 1; }

# Atoll's changelog entry, and Priel: "enabled", so that a build without it fails instead of leaving the gestures out
{
	printf 'gnome-contacts (%s) unstable; urgency=medium\n\n' "$VERSION"
	printf '  * Atoll: Contacts for a phone (atoll-os/gnome-contacts, PATCHES.md).\n'
	printf '  * Call, write and send mail from a contact; swipe a row to write, long press for a menu.\n'
	printf '  * Sections by letter, search and add at the bottom edge of a narrow window.\n'
	printf '  * Pull the list down to sync online address books.\n'
	printf '  * Labels of numbers and addresses show in every language.\n'
	printf '  * Invisible characters no longer get into phone numbers.\n'
	printf '  * Calls can hand over a number to save, and open the first contact, too.\n'
	printf '  * Swipe a row to the left to delete; one toast undoes all deletions in a row.\n'
	printf '  * The main menu is a sheet in a narrow window; buttons are 44 px to touch.\n'
	printf '  * Cancel and Save (Add for a new contact) are at the top.\n'
	printf '  * The on-screen keyboard stays closed after deleting, no text cursor in a name.\n'
	printf '  * An open dialog follows the window; its close button has a German name.\n'
	printf '  * A contact file opens here: it shows what is in it and adds it when asked.\n'
	printf '  * The list scrolls more smoothly: a row no longer makes its menu, asks for apps or reads pictures again.\n'
	printf '  * A picture that loads late no longer shows up at another contact.\n\n'
	printf ' -- Pascal Garber <pascal@artandcode.studio>  %s\n\n' "$(date -u -R -d "@$sde")"
	cat debian/changelog
} > debian/changelog.new
mv debian/changelog.new debian/changelog
sed -i 's/^ libportal-gtk4-dev.*/&\n libpriel-0-dev (>= 0.0.9),/' debian/control
sed -i 's/dh_auto_configure -- /&-Dpriel=enabled /' debian/rules
grep -q '^ libpriel-0-dev (>= 0.0.9),$' debian/control && grep -q -e '-Dpriel=enabled' debian/rules ||
	{ echo "Debian's control or rules changed: Priel is not in them" >&2; exit 1; }

# build dependencies from Debian's control file
apt-get build-dep -y -qq --no-install-recommends ./
log "build dependencies installed ($(( $(date +%s) - t0 )) s)"
s=$(date +%s)
# a session bus: the app of the tests asks it for the address books, and without one they end
GDK_BACKEND=x11 GTK_A11Y=none dbus-run-session -- xvfb-run -a dpkg-buildpackage -b -uc -us > "$W/build.txt" 2>&1 || { tail -60 "$W/build.txt" >&2; exit 1; }
grep -E '^(Ok|Fail):' "$W/build.txt" || { echo "the fork's tests did not run" >&2; exit 1; }
log "built in $(( ($(date +%s) - s) / 60 )) min"

ls "$W"/gnome-contacts_"${VERSION}"_*.deb > /dev/null || { echo "no gnome-contacts_$VERSION deb" >&2; exit 1; }
dpkg-deb -f "$W"/gnome-contacts_"${VERSION}"_*.deb Depends | grep -q 'libpriel-0-0' ||
	{ echo "the deb does not depend on libpriel-0-0" >&2; exit 1; }
cp "$W"/gnome-contacts_"${VERSION}"_*.deb "$out/"
log "deb ($arch) in $(( ($(date +%s) - t0) / 60 )) min"
ls -l "$out"
rm -rf "$W"
