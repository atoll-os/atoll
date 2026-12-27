#!/bin/sh
# build.sh [OUTDIR]: GNOME Camera (Snapshot) for a phone (the atoll-os/snapshot fork) as a Debian package, built from a
# pinned commit with Debian's own packaging of the same upstream release, against Debian sid. Runs as root INSIDE a
# debian:sid container, for the container's architecture (arm64 or amd64); see README.md. OUTDIR (./out by default)
# gets the .deb and the source tarball (the GPL asks for the corresponding source).
# Settings: JOBS (the container's cores).
set -eu

# the fork at COMMIT: upstream 51.0 plus PATCHES.md's commits. DEBIAN is the Debian version of that upstream release,
# whose debian/ directory (sha256 DEBIAN_SHA) is used; VERSION is DEBIAN plus +atollN
URL=https://github.com/atoll-os/snapshot.git
COMMIT=788f193beb76117c1f2218b6a294c5a377925cde
DEBIAN=51.0-2
DEBIAN_SHA=6452eb1045d7476945553ba41d7fecc6833134e879d42632f431b2604e866bdd
VERSION=51.0-2+atoll5

[ "$(id -u)" = 0 ] || { echo "build.sh: run as root, in a debian:sid container" >&2; exit 1; }
mkdir -p "${1:-out}"
out=$(cd "${1:-out}" && pwd)
arch=$(dpkg --print-architecture)
# the fork's unit tests run in the build (dh_auto_test)
export DEB_BUILD_OPTIONS="parallel=${JOBS:-$(nproc)}"
export CARGO_BUILD_JOBS="${JOBS:-$(nproc)}"
log() { echo "build.sh: $*"; }
t0=$(date +%s)

export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
# the GStreamer plugins are for the unit tests: the zoom, and the choice of the video encoder, which is skipped without
# camerabin, openh264enc (bad) and x264enc (ugly)
apt-get install -y -qq --no-install-recommends build-essential ca-certificates git curl xz-utils dpkg-dev debhelper \
	gstreamer1.0-plugins-base gstreamer1.0-plugins-good gstreamer1.0-plugins-bad gstreamer1.0-plugins-ugly

W=$(mktemp -d /var/tmp/atoll-snapshot.XXXXXX)
src=$W/src
git init -q "$src"
git -C "$src" fetch -q --depth 1 "$URL" "$COMMIT"
git -C "$src" -c advice.detachedHead=false checkout -q FETCH_HEAD
[ "$(git -C "$src" rev-parse HEAD)" = "$COMMIT" ] || { echo "$URL: not $COMMIT" >&2; exit 1; }

# the source tarball: git archive of the commit
s=$W/tar/gnome-snapshot-$VERSION
mkdir -p "$s"
git -C "$src" archive HEAD | tar -x -C "$s"
sde=$(git -C "$src" log -1 --format=%ct)
tar -C "$W/tar" --sort=name --owner=0 --group=0 --numeric-owner --mtime="@$sde" -cf - "gnome-snapshot-$VERSION" |
	xz -T0 > "$out/gnome-snapshot_$VERSION.orig.tar.xz"

# Debian's packaging of the same release
curl -fsSL -o "$W/debian.tar.xz" "https://deb.debian.org/debian/pool/main/g/gnome-snapshot/gnome-snapshot_$DEBIAN.debian.tar.xz"
echo "$DEBIAN_SHA  $W/debian.tar.xz" | sha256sum -c -
cd "$src"
rm -rf debian
tar -xf "$W/debian.tar.xz" -C "$src"

# Debian's patches fit the build to its crates and stay. The fork needs two more features of ashpd: Debian has a package
# for each, and the line with them is context in two of the patches, which dpkg-source applies without any fuzz
sed -i '/^ ashpd = /s/"camera"\] }$/"camera", "email", "open_uri"] }/' debian/patches/*.patch
sed -i 's/^ librust-ashpd-0\.13+camera-dev,$/&\n librust-ashpd-0.13+email-dev,\n librust-ashpd-0.13+open-uri-dev,/' debian/control
line=$(grep '^ashpd = ' Cargo.toml)
grep -qxF " $line" debian/patches/relax-deps.patch && grep -q '^ librust-ashpd-0.13+open-uri-dev,$' debian/control ||
	{ echo "Debian's patches or control changed, or the fork's ashpd line: look" >&2; exit 1; }

# x264enc, which the fork records with on ARM. Not only recommended: without it the app takes openh264enc, and a video on
# a OnePlus 6T stutters
sed -i 's/^ gstreamer1\.0-pipewire,$/&\n gstreamer1.0-plugins-ugly,/' debian/control
grep -q '^ gstreamer1.0-plugins-ugly,$' debian/control || { echo "Debian's control changed: look" >&2; exit 1; }

# the app uses the encoder of the phone's chip as soon as the user may open it. The udev rule of atoll-phone closes it where
# the kernel is not safe, on every phone since 0.1.40. Breaks and not Depends: a computer needs no atoll-phone
sed -i 's/^Recommends: libcamera-ipa, libspa-0\.2-libcamera$/&\nBreaks: atoll-phone (<< 0.1.40)/' debian/control
grep -q '^Breaks: atoll-phone (<< 0.1.40)$' debian/control || { echo "Debian's control changed: look" >&2; exit 1; }

# Atoll's changelog entry
{
	printf 'gnome-snapshot (%s) unstable; urgency=medium\n\n' "$VERSION"
	printf '  * Atoll: Camera for a phone (atoll-os/snapshot, PATCHES.md).\n'
	printf '  * Photos and videos are upright however the phone is held.\n'
	printf '  * Zoom with two fingers, in the viewfinder, while recording and in pictures.\n'
	printf '  * Several lenses at the back are one camera, where the device says which is which.\n'
	printf '  * Share and delete at the bottom of the gallery; a deletion can be undone.\n'
	printf '  * Swipe between photo, video and QR code.\n'
	printf '  * The camera is off behind the lock screen and the gallery.\n'
	printf '  * Buttons and menus are 44 px to touch in a narrow window.\n'
	printf '  * Videos are recorded with x264enc on ARM, which a phone keeps up with.\n\n'
	printf ' -- Pascal Garber <pascal@artandcode.studio>  %s\n\n' "$(date -u -R -d "@$sde")"
	cat debian/changelog
} > debian/changelog.new
mv debian/changelog.new debian/changelog

# build dependencies from Debian's control file. sid can lack one for days, while a new version of a crate waits for the
# crates that use it (rust-itertools 0.15 and rust-bindgen, 2026-12-26). testing still has the old one: apt takes a package
# from there only where sid's does not fit
echo 'deb [signed-by=/usr/share/keyrings/debian-archive-keyring.gpg] http://deb.debian.org/debian testing main' \
	> /etc/apt/sources.list.d/testing.list
printf 'Package: *\nPin: release a=testing\nPin-Priority: 100\n' > /etc/apt/preferences.d/testing
apt-get update -qq
apt-get build-dep -y -qq --no-install-recommends --no-strict-pinning ./
log "build dependencies installed ($(( $(date +%s) - t0 )) s)"
s=$(date +%s)
dpkg-buildpackage -b -uc -us > "$W/build.txt" 2>&1 || {
	tail -60 "$W/build.txt" >&2
	cat "$src"/obj-*/meson-logs/testlog.txt >&2 2> /dev/null || :
	exit 1
}
# meson counts all of cargo's tests as one, its log has them
grep -h '^test ' "$src"/obj-*/meson-logs/testlog.txt | grep -c ' ok$' > "$W/tests" ||
	{ echo "the fork's tests did not run" >&2; exit 1; }
log "built in $(( ($(date +%s) - s) / 60 )) min, $(cat "$W/tests") unit tests"

ls "$W"/gnome-snapshot_"${VERSION}"_*.deb > /dev/null || { echo "no gnome-snapshot_$VERSION deb" >&2; exit 1; }
cp "$W"/gnome-snapshot_"${VERSION}"_*.deb "$out/"
log "deb ($arch) in $(( ($(date +%s) - t0) / 60 )) min"
ls -l "$out"
rm -rf "$W"
