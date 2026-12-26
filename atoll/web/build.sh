#!/bin/sh
# build.sh [OUTDIR]: GNOME Web for a phone (the atoll-os/epiphany fork) as Debian packages, built from a
# pinned commit with Debian's own packaging of the same upstream release, against Debian sid. Runs as root INSIDE a
# debian:sid container, for the container's architecture (arm64 or amd64); see README.md. OUTDIR (./out by default)
# gets the .debs and the source tarball (the GPL asks for the corresponding source), and in OUTDIR/priel the packages of
# Priel it was built with: Priel is not in Debian, ../priel/build.sh builds them first.
# Settings: JOBS (the container's cores).
set -eu

# the fork at COMMIT: upstream 51.3 plus PATCHES.md's commits. DEBIAN is the Debian version of that upstream release,
# whose debian/ directory (sha256 DEBIAN_SHA) is used; VERSION is DEBIAN plus +atollN
URL=https://github.com/atoll-os/epiphany.git
COMMIT=88ffe5cf3ee28896264d55220a9eb1d0fccdba33
DEBIAN=51.3-1
DEBIAN_SHA=4295723395a5837f787e99287df61865b216dd0fc3d038e21135be264f32824f
VERSION=51.3-1+atoll7

here=$(cd "$(dirname "$0")" && pwd)
[ "$(id -u)" = 0 ] || { echo "build.sh: run as root, in a debian:sid container" >&2; exit 1; }
mkdir -p "${1:-out}"
out=$(cd "${1:-out}" && pwd)
arch=$(dpkg --print-architecture)
# the fork's tests run in the build (dh_auto_test), under Xvfb as in Debian's rules
export DEB_BUILD_OPTIONS="parallel=${JOBS:-$(nproc)}"
log() { echo "build.sh: $*"; }
# failed: the output of the tests that failed, which the end of the log may not have
failed() {
	awk 'function put() { if (bad) printf "%s", block; block = ""; bad = 0 }
		/^=+ *[0-9]+\/[0-9]+ *=+$/ { put(); on = 1 }
		/^Summary of Failures:/ { put(); on = 0 }
		on { block = block $0 "\n" }
		on && /^result: / && !/exit status (0|77)$/ { bad = 1 }
		END { put() }' "$1" | tail -200
}
t0=$(date +%s)

export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq --no-install-recommends build-essential ca-certificates git curl xz-utils dpkg-dev debhelper

# Priel, in a shell of its own: its build has other settings
sh "$here/../priel/build.sh" "$out/priel"
apt-get install -y -qq --no-install-recommends "$out"/priel/libpriel-0-0_*.deb "$out"/priel/gir1.2-priel-0_*.deb \
	"$out"/priel/libpriel-0-dev_*.deb

W=$(mktemp -d /var/tmp/atoll-web.XXXXXX)
src=$W/src
git init -q "$src"
git -C "$src" fetch -q --depth 1 "$URL" "$COMMIT"
git -C "$src" -c advice.detachedHead=false checkout -q FETCH_HEAD
[ "$(git -C "$src" rev-parse HEAD)" = "$COMMIT" ] || { echo "$URL: not $COMMIT" >&2; exit 1; }

# the source tarball: git archive of the commit
s=$W/tar/epiphany-browser-$VERSION
mkdir -p "$s"
git -C "$src" archive HEAD | tar -x -C "$s"
sde=$(git -C "$src" log -1 --format=%ct)
tar -C "$W/tar" --sort=name --owner=0 --group=0 --numeric-owner --mtime="@$sde" -cf - "epiphany-browser-$VERSION" |
	xz -T0 > "$out/epiphany-browser_$VERSION.orig.tar.xz"
# with a repository there, Web would call itself by the commit instead of 51.3
rm -rf "$src/.git"

# Debian's packaging of the same release
curl -fsSL -o "$W/debian.tar.xz" "https://deb.debian.org/debian/pool/main/e/epiphany-browser/epiphany-browser_$DEBIAN.debian.tar.xz"
echo "$DEBIAN_SHA  $W/debian.tar.xz" | sha256sum -c -
cd "$src"
rm -rf debian
tar -xf "$W/debian.tar.xz" -C "$src"
# Debian's three patches (the app's name, its bookmarks, a test that needs a display) go on top of ours in
# dpkg-buildpackage; it stops when one does not apply

# Atoll's changelog entry, and Priel: "enabled", so that a build without it fails instead of leaving the gesture out
{
	printf 'epiphany-browser (%s) unstable; urgency=medium\n\n' "$VERSION"
	printf '  * Atoll: Web for a phone (atoll-os/epiphany, PATCHES.md).\n'
	printf '  * A long press on the page opens a sheet; "Select Text..." shows its text to copy.\n'
	printf '  * The menus are the menu sheet of Priel.\n'
	printf '  * A pull reloads only when the page did not take the touch itself.\n'
	printf '  * With large text the bookmark, encoding and tab views fit in 360 px.\n'
	printf '  * The downloads are a sheet; a finished one opens from its message.\n'
	printf '  * The start page has two columns and undistorted pictures.\n'
	printf '  * Web apps: a message when one is installed, and a list that fits in 360 px.\n'
	printf '  * Pull a page down at its top to reload it.\n'
	printf '  * With an on-screen keyboard open the field stays in view and the bars make room.\n'
	printf '  * Swipe a tab in the overview to the side to close it.\n'
	printf '  * In a narrow window the address and the buttons follow the finger while scrolling.\n'
	printf '  * Swipe on the address for the next tab; undo for a closed tab in the overview.\n'
	printf '  * Both menus are one sheet, and the history fits in 360 px.\n'
	printf '  * A long press on a link or a picture opens a sheet.\n'
	printf '  * The search in the page is at the bottom; suggestions show only the term.\n'
	printf '  * Back and Forward are right after the bookmarks or the tabs were closed.\n'
	printf '  * The sheets are named after their menus and leave out the keyboard shortcuts.\n'
	printf '  * Buttons in the header bars of a narrow window are 44 px to touch.\n\n'
	printf ' -- Pascal Garber <pascal@artandcode.studio>  %s\n\n' "$(date -u -R -d "@$sde")"
	cat debian/changelog
} > debian/changelog.new
mv debian/changelog.new debian/changelog
sed -i 's/^ libportal-gtk4-dev.*/&\n libpriel-0-dev (>= 0.0.9),/' debian/control
printf '\noverride_dh_auto_configure:\n\tdh_auto_configure -- -Dpriel=enabled\n' >> debian/rules
grep -q '^ libpriel-0-dev (>= 0.0.9),$' debian/control && [ "$(grep -c '^override_dh_auto_configure:' debian/rules)" = 1 ] ||
	{ echo "Debian's control or rules changed: Priel is not in them" >&2; exit 1; }

# WebKit puts its processes in a sandbox that needs user namespaces, which a container on GitHub's runners may not make:
# off, but only for the tests of this build. A variable of that one target in debian/rules gets into no package
grep -q '^override_dh_auto_test:$' debian/rules || { echo "Debian's rules changed: no target for the tests" >&2; exit 1; }
printf '\noverride_dh_auto_test: export WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS=1\n' >> debian/rules

# build dependencies from Debian's control file
apt-get build-dep -y -qq --no-install-recommends ./
log "build dependencies installed ($(( $(date +%s) - t0 )) s)"
s=$(date +%s)
# not as root: a test of upstream's expects that it may not delete everything
chmod 755 "$W"; mkdir "$W/home"; chown -R nobody:nogroup "$W"
setpriv --reuid nobody --regid nogroup --clear-groups env HOME="$W/home" \
	dpkg-buildpackage -b -uc -us > "$W/build.txt" 2>&1 || { failed "$W/build.txt" >&2; tail -20 "$W/build.txt" >&2; exit 1; }
log "built in $(( ($(date +%s) - s) / 60 )) min; tests: $(grep -E "^(Ok|Fail|Skipped):" "$W/build.txt" | tr -s " \n" " ")"

for p in "epiphany-browser_${VERSION}_$arch" "epiphany-browser-data_${VERSION}_all"; do
	[ -f "$W/$p.deb" ] || { echo "no $p.deb" >&2; exit 1; }
	cp "$W/$p.deb" "$out/"
done
dpkg-deb -f "$out/epiphany-browser_${VERSION}_$arch.deb" Depends | grep -q 'libpriel-0-0' ||
	{ echo "the deb does not depend on libpriel-0-0" >&2; exit 1; }
log "debs ($arch) in $(( ($(date +%s) - t0) / 60 )) min"
ls -l "$out"
rm -rf "$W"
