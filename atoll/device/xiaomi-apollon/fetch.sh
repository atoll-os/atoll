#!/bin/sh
# SPDX-License-Identifier: MIT
# fetch.sh OUT: what device-zip.py takes, in OUT (new):
#   kernel/        the release of linux-apollon pins.env names, its modules unpacked
#   update-binary  LineageOS's updater (atoll/image/lineage-fetch.sh)
#   hexagonrpc/    the sensor DSP's file server (hexagonrpc.sh)
# Every file of the release is checked against its SHA256SUMS, and that against pins.env. Needs gh (a token in GH_TOKEN),
# curl, python3, unzip, the network and what hexagonrpc.sh needs; no root.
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
tar -xzf modules-*.tar.gz
rm modules-*.tar.gz
sh "$here/../../image/lineage-fetch.sh" "$OUT" update-binary
sh "$here/hexagonrpc.sh" "$OUT/hexagonrpc"
