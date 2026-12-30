#!/bin/sh
# SPDX-License-Identifier: MIT
# fetch.sh OUT: what device-zip.py takes, in OUT (new):
#   kernel/        the release of linux-apollon pins.env names, its modules unpacked
#   update-binary  LineageOS's updater
#   hexagonrpc/    the sensor DSP's file server (hexagonrpc.sh)
# Everything downloaded is checked against pins.env, and only files the release's SHA256SUMS names are used. Needs gh (a
# token in GH_TOKEN), the network and what hexagonrpc.sh needs; no root.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
. "$here/pins.env"
OUT=${1:?usage: fetch.sh OUT}
mkdir "$OUT"
OUT=$(cd "$OUT" && pwd)
gh release download "$KERNEL_RELEASE" -R "$KERNEL_REPO" -D "$OUT/kernel"
cd "$OUT/kernel"
echo "$KERNEL_SUMS  SHA256SUMS" | sha256sum -c --quiet
sha256sum -c --quiet SHA256SUMS
for f in *; do
	[ "$f" = SHA256SUMS ] || awk -v n="$f" '$2 == n { f = 1 } END { exit !f }' SHA256SUMS ||
		{ echo "fetch: $f is not in the release's SHA256SUMS" >&2; exit 1; }
done
modules=$(awk '$2 ~ /^modules-[A-Za-z0-9._+-]+\.tar\.gz$/ { print $2 }' SHA256SUMS)
[ -f "$modules" ] || { echo "fetch: SHA256SUMS does not name one archive of modules" >&2; exit 1; }
tar -xzf "$modules"
rm "$modules"
gh release download "$UPDATER_RELEASE" -R "$KERNEL_REPO" -p update-binary -O "$OUT/update-binary"
echo "$UPDATER_SUM  $OUT/update-binary" | sha256sum -c --quiet
sh "$here/hexagonrpc.sh" "$OUT/hexagonrpc"
