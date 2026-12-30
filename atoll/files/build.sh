#!/bin/sh
# build.sh [OUTDIR]: GNOME Files for a phone (the atoll-os/nautilus fork) as Debian packages, built from a
# pinned commit with Debian's own packaging of the same upstream release, against Debian sid. Runs as root INSIDE a
# debian:sid container, for the container's architecture (arm64 or amd64); see README.md. OUTDIR (./out by default)
# gets the .debs and the source tarball (the GPL asks for the corresponding source), and in OUTDIR/priel the packages of
# Priel it was built with: Priel is not in Debian, ../priel/build.sh builds them first.
# Settings: JOBS (the container's cores).
set -eu

# the fork at COMMIT: upstream 51.0.1 plus PATCHES.md's commits. DEBIAN is the Debian version of that upstream release,
# whose debian/ directory (sha256 DEBIAN_SHA) is used; VERSION is DEBIAN plus +atollN. ORIG_SHA is Debian's upstream
# tarball: it has the subproject libgxdp, which the git tree only names, and a build must not fetch
URL=https://github.com/atoll-os/nautilus.git
COMMIT=fb3c4e1459efa07499010ecdf035db9d78baaa75
DEBIAN=51.0.1-3
DEBIAN_SHA=adaa0bb216a9690a2d5347e5c55a9672002b58902777669a9dec704a97307168
ORIG_SHA=a00db908fd65026cbd5dc634e12d189de8eba2b03f105d2425341768a5ee92fb
VERSION=51.0.1-3+atoll6
PACKAGES="nautilus nautilus-data libnautilus-extension4 libnautilus-extension-dev gir1.2-nautilus-4.1"
# Debian's patches we know: this one switches off the file chooser's test, which aborts under Xvfb
PATCHES=debian/test-Disable-portal-file-chooser-test.patch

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
apt-get install -y -qq --no-install-recommends build-essential ca-certificates git curl xz-utils dpkg-dev debhelper binutils

# Priel, in a shell of its own: its build has other settings
sh "$here/../priel/build.sh" "$out/priel"
apt-get install -y -qq --no-install-recommends "$out"/priel/libpriel-0-0_*.deb "$out"/priel/gir1.2-priel-0_*.deb \
	"$out"/priel/libpriel-0-dev_*.deb

W=$(mktemp -d /var/tmp/atoll-files.XXXXXX)
src=$W/src
git init -q "$src"
git -C "$src" fetch -q --depth 1 "$URL" "$COMMIT"
git -C "$src" -c advice.detachedHead=false checkout -q FETCH_HEAD
[ "$(git -C "$src" rev-parse HEAD)" = "$COMMIT" ] || { echo "$URL: not $COMMIT" >&2; exit 1; }

# libgxdp, from Debian's tarball of the same release
POOL=https://deb.debian.org/debian/pool/main/n/nautilus
curl -fsSL -o "$W/orig.tar.xz" "$POOL/nautilus_${DEBIAN%-*}.orig.tar.xz"
echo "$ORIG_SHA  $W/orig.tar.xz" | sha256sum -c -
tar -xf "$W/orig.tar.xz" -C "$src" --strip-components=1 "nautilus-${DEBIAN%-*}/subprojects/libgxdp"

# the source tarball: git archive of the commit, and libgxdp
s=$W/tar/nautilus-$VERSION
mkdir -p "$s"
git -C "$src" archive HEAD | tar -x -C "$s"
cp -a "$src/subprojects/libgxdp" "$s/subprojects/"
sde=$(git -C "$src" log -1 --format=%ct)
tar -C "$W/tar" --sort=name --owner=0 --group=0 --numeric-owner --mtime="@$sde" -cf - "nautilus-$VERSION" |
	xz -T0 > "$out/nautilus_$VERSION.orig.tar.xz"

# Debian's packaging of the same release
curl -fsSL -o "$W/debian.tar.xz" "$POOL/nautilus_$DEBIAN.debian.tar.xz"
echo "$DEBIAN_SHA  $W/debian.tar.xz" | sha256sum -c -
cd "$src"
rm -rf debian
tar -xf "$W/debian.tar.xz" -C "$src"
[ "$(cat debian/patches/series 2> /dev/null)" = "$PATCHES" ] || { echo "Debian patches $DEBIAN anew: they may clash with ours, look" >&2; exit 1; }
# dpkg-source takes a patch only if every line around it is Debian's; the fork has a test more next to it
patch -p1 < "debian/patches/$PATCHES"
rm debian/patches/series

# Atoll's changelog entry, and Priel: "enabled", so that a build without it fails instead of leaving the sheets out.
# 0.0.9 is the first with the style priel-touch
{
	printf 'nautilus (%s) unstable; urgency=medium\n\n' "$VERSION"
	printf '  * Atoll: Files for a phone (atoll-os/nautilus, PATCHES.md).\n'
	printf '  * A tap opens; a long press selects, and dragging on selects a range.\n'
	printf '  * A bar at the bottom shares, copies, moves and deletes the selection.\n'
	printf '  * The list shows names, with size and date below; dialogs fit the screen.\n'
	printf '  * The file chooser fits a screen of 360 px (atoll-os/nautilus#2).\n'
	printf '  * Swiping from the edge goes back; recent files are in the bottom bar; files\n    are dimmed when choosing a folder (atoll-os/nautilus#4).\n'
	printf '  * Renaming opens a sheet; messages are short in a narrow window (#4).\n'
	printf '  * Menus are sheets in a narrow window, with Priel (atoll-os/nautilus#5).\n'
	printf '  * A finger scrolls on empty space, too; buttons are 44 px to touch.\n'
	printf '  * The main menu in its sheet is shorter.\n'
	printf '  * The path of a narrow window begins with a whole name and is 44 px to touch.\n'
	printf '  * gnome-sushi is only suggested: it previews with the space bar of a keyboard\n    and needs LibreOffice.\n\n'
	printf ' -- Pascal Garber <pascal@artandcode.studio>  %s\n\n' "$(date -u -R -d "@$sde")"
	cat debian/changelog
} > debian/changelog.new
mv debian/changelog.new debian/changelog
sed -i 's/^\t\t-Ddocs=true \\$/&\n\t\t-Dpriel=enabled \\/' debian/rules
grep -q -- '-Dpriel=enabled' debian/rules || { echo "Debian's rules changed: Priel is not in them" >&2; exit 1; }
sed -i 's/^ libportal-gtk4-dev .*,$/&\n libpriel-0-dev (>= 0.0.9),/' debian/control
grep -q '^ libpriel-0-dev' debian/control || { echo "Debian's control changed: Priel is not in it" >&2; exit 1; }
# gnome-sushi, the preview on the space bar, depends on LibreOffice since 51: a phone gets it only when asked for
sed -i '/^Recommends:$/,/^[A-Z]/{/^ gnome-sushi,$/d}; s/^Recommends:$/Suggests:\n gnome-sushi,\n&/' debian/control

# build dependencies from Debian's control file
apt-get build-dep -y -qq --no-install-recommends ./
log "build dependencies installed ($(( $(date +%s) - t0 )) s)"
s=$(date +%s)
dpkg-buildpackage -b -uc -us > "$W/build.txt" 2>&1 || {
	tail -60 "$W/build.txt"
	# meson prints the tests as they end, so a failed one is far up: its own output once more, from meson's log
	for t in "$src"/obj-*/meson-logs/testlog*.json; do
		[ ! -f "$t" ] || python3 -I "$here/../tools/failed-tests.py" "$t"
	done
	exit 1
} >&2
log "built in $(( ($(date +%s) - s) / 60 )) min"

for p in $PACKAGES; do
	cp "$W/${p}_${VERSION}_$arch.deb" "$out/" 2> /dev/null || cp "$W/${p}_${VERSION}_all.deb" "$out/" ||
		{ echo "no ${p}_$VERSION deb" >&2; exit 1; }
done
# without Priel the menus are popovers and nothing says so: look at what was built
dpkg-deb -f "$out/nautilus_${VERSION}_$arch.deb" Depends | grep -q 'libpriel-0-0' ||
	{ echo "the deb does not depend on libpriel-0-0" >&2; exit 1; }
for r in Depends:no Recommends:no Suggests:yes; do
	if dpkg-deb -f "$out/nautilus_${VERSION}_$arch.deb" "${r%:*}" | grep -qw gnome-sushi; then has=yes; else has=no; fi
	[ $has = "${r#*:}" ] || { echo "gnome-sushi in the deb's ${r%:*}: $has, not ${r#*:}" >&2; exit 1; }
done
dpkg-deb -x "$out/nautilus_${VERSION}_$arch.deb" "$W/deb"
objdump -p "$W/deb/usr/bin/nautilus" | grep -q 'NEEDED *libpriel-0\.so' ||
	{ echo "nautilus is not linked to libpriel-0.so" >&2; exit 1; }
log "debs ($arch) in $(( ($(date +%s) - t0) / 60 )) min"
ls -l "$out"
rm -rf "$W"
