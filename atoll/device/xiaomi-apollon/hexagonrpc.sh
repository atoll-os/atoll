#!/bin/sh
# SPDX-License-Identifier: MIT
# hexagonrpc.sh OUT: hexagonrpcd for the sensor DSP, from upstream and patches/hexagonrpc, for device-zip.py --hexagonrpc.
# Debian's 0.4.0 refuses the DSP every write. Needs git, meson, ninja, gcc-aarch64-linux-gnu; the network for the clone,
# or SRC=DIR with a clone of upstream.
set -eu
[ $# = 1 ] || { echo "usage: hexagonrpc.sh OUT" >&2; exit 1; }
HERE=$(cd "$(dirname "$0")" && pwd) SET=0.5.0-24-g40e5041
PATCHES=$(cd "$HERE/../../../patches/hexagonrpc/$SET" && pwd)
mkdir "$1"; OUT=$(cd "$1" && pwd)
W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
git clone -q "${SRC:-https://github.com/linux-msm/hexagonrpc.git}" "$W/src"
cd "$W/src"
git checkout -q 598b591
while read -r p; do git apply "$PATCHES/$p"; done < "$PATCHES/series"
cat > "$W/cross" <<X
[binaries]
c = 'aarch64-linux-gnu-gcc'
strip = 'aarch64-linux-gnu-strip'
pkg-config = 'false'
[host_machine]
system = 'linux'
cpu_family = 'aarch64'
cpu = 'aarch64'
endian = 'little'
X
meson setup "$W/build" --cross-file "$W/cross" --prefix /usr --libdir lib --buildtype release --strip >/dev/null
ninja -C "$W/build" >/dev/null
DESTDIR="$W/stage" meson install -C "$W/build" >/dev/null
cp "$(find "$W/stage" -name hexagonrpcd -type f)" "$OUT/hexagonrpcd"
cp "$W/stage/usr/lib/libhexagonrpc.so.0.5" COPYING "$OUT/"
echo "hexagonrpc 598b591 with patches/hexagonrpc/$SET" > "$OUT/SOURCE"
