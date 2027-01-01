#!/bin/sh
# build.sh [OUTDIR]: Hylki (hyprlab/hylki, the email app) as a Debian package, built from a release tag's tarball with the
# debian/ next to this file and the patches in it, against Debian sid. Runs as root INSIDE a debian:sid container, for
# the container's architecture (arm64 or amd64); see README.md. OUTDIR (./out by default) gets the .deb and the source
# package (.dsc, two .orig tarballs, .debian.tar.*; the AGPL asks for the corresponding source). The second tarball has
# the crates Cargo.lock names, by their hashes there: the build itself needs no network.
# Settings: JOBS (the container's cores).
set -eu

# Hylki's tag vUPSTREAM and the sha256 of GitHub's tarball of it; VERSION is UPSTREAM plus the packaging's revision
UPSTREAM=2.4.0
SHA=9e75224187887738b50c70a09f52f9f7d8ac426da345fc6b8605248567cad5b0
VERSION=2.4.0-1+atoll3
URL=https://github.com/hyprlab/hylki/archive/refs/tags/v$UPSTREAM.tar.gz

here=$(cd "$(dirname "$0")" && pwd)
[ "$(id -u)" = 0 ] || { echo "build.sh: run as root, in a debian:sid container" >&2; exit 1; }
mkdir -p "${1:-out}"
out=$(cd "${1:-out}" && pwd)
arch=$(dpkg --print-architecture)
# nocheck: Hylki's own tests run upstream; test.sh checks the package
export DEB_BUILD_OPTIONS="parallel=${JOBS:-$(nproc)} nocheck"
log() { echo "build.sh: $*"; }
t0=$(date +%s)

export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq --no-install-recommends build-essential ca-certificates curl xz-utils dpkg-dev debhelper cargo

v=$(dpkg-parsechangelog -l "$here/debian/changelog" -S Version)
[ "$v" = "$VERSION" ] || { echo "build.sh: VERSION $VERSION, debian/changelog $v" >&2; exit 1; }
[ "${VERSION%-*}" = "$UPSTREAM" ] || { echo "build.sh: VERSION $VERSION is not of UPSTREAM $UPSTREAM" >&2; exit 1; }

W=$(mktemp -d /var/tmp/atoll-hylki.XXXXXX)
trap 'rm -rf "$W"' EXIT
orig=$W/hylki_$UPSTREAM.orig.tar.gz
curl -fsSL -o "$orig" "$URL"
echo "$SHA  $orig" | sha256sum -c -
mkdir "$W/src"
tar -xzf "$orig" -C "$W/src" --strip-components=1
cd "$W/src"

# the crates, with the configuration that points cargo at them; the same input gives the same tarball
mkdir "$W/crates"
CARGO_HOME=$W/cargo cargo vendor --locked --versioned-dirs "$W/crates/vendor" > "$W/config.toml" 2> "$W/vendor.log" ||
	{ tail -20 "$W/vendor.log" >&2; exit 1; }
sed "s|$W/crates/||" "$W/config.toml" > "$W/crates/vendor/config.toml"
tar -C "$W/crates" --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner -cJf "$W/hylki_$UPSTREAM.orig-vendor.tar.xz" vendor
mv "$W/crates/vendor" vendor
log "crates in $(( $(date +%s) - t0 )) s"

cp -r "$here/debian" debian
# build dependencies from the control file
apt-get build-dep -y -qq --no-install-recommends ./
log "build dependencies installed ($(( $(date +%s) - t0 )) s)"
s=$(date +%s)
dpkg-buildpackage -uc -us > "$W/build.txt" 2>&1 || { tail -60 "$W/build.txt" >&2; exit 1; }
log "built in $(( $(date +%s) - s )) s"

cp "$W"/hylki_"$VERSION"_"$arch".deb "$W"/*.dsc "$W"/*.orig*.tar.* "$W"/*.debian.tar.* "$out/"
log "deb ($arch) in $(( $(date +%s) - t0 )) s"
ls -l "$out"
