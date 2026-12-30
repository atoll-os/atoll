#!/bin/sh
# SPDX-License-Identifier: MIT
# modem-tools.sh OUT: the two programs the Mi 10T Pro's modem needs beside ModemManager, for device-zip.py --modem.
#   tqftpserv  gives the modem the networks' settings. Debian's says version 1 of the service, this modem asks for 3
#   81voltd    brings up the connection for calls over LTE when the modem asks for it. Debian's finds a modem on QRTR
#              node 0 only, and does not try again when a connection failed as the phone woke up
# Needs curl or SRC=DIR with both archives, meson, ninja, gcc-aarch64-linux-gnu, pkgconf and the arm64 packages
# libqrtr-dev, libzstd-dev, libqmi-glib-dev, libmm-glib-dev.
set -eu
[ $# = 1 ] || { echo "usage: modem-tools.sh OUT" >&2; exit 1; }
PATCHES=$(cd "$(dirname "$0")/../../../patches" && pwd)
mkdir "$1"; OUT=$(cd "$1" && pwd)
W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
cat > "$W/cross" <<C
[binaries]
c = 'aarch64-linux-gnu-gcc'
ar = 'aarch64-linux-gnu-ar'
strip = 'aarch64-linux-gnu-strip'
pkg-config = 'aarch64-linux-gnu-pkg-config'
[host_machine]
system = 'linux'
cpu_family = 'aarch64'
cpu = 'aarch64'
endian = 'little'
[built-in options]
c_std = 'gnu23'
C

# build NAME VERSION SHA256 URL LICENCE-FILE
build() {
	if [ -n "${SRC:-}" ]; then cp "$SRC/$1.tgz" "$W/$1.tgz"; else curl -fsSL -o "$W/$1.tgz" "$4"; fi
	echo "$3  $W/$1.tgz" | sha256sum -c - >/dev/null
	mkdir "$W/$1"
	tar xzf "$W/$1.tgz" -C "$W/$1" --strip-components=1
	while read -r p; do patch -d "$W/$1" -p1 -s < "$PATCHES/$1/$2/$p"; done < "$PATCHES/$1/$2/series"
	# quiet unless it fails: meson and ninja write their errors to standard output
	{ meson setup "$W/$1/b" "$W/$1" --cross-file "$W/cross" --prefix /usr --buildtype release --strip &&
		ninja -C "$W/$1/b" && DESTDIR="$W/stage" meson install -C "$W/$1/b"; } > "$W/log" 2>&1 || { cat "$W/log"; exit 1; }
	cp "$W/stage/usr/bin/$1" "$OUT/$1"
	cp "$W/$1/$5" "$OUT/COPYING.$1"
	echo "$1 $2 with patches/$1/$2" >> "$OUT/SOURCE"
}
build tqftpserv 1.3 87a3845e8f47b42f31d8aaad04c5e0707e391b3954d096aeff6f0a03467dc33f \
	https://github.com/linux-msm/tqftpserv/archive/refs/tags/v1.3.tar.gz LICENSE
build 81voltd 1.2.0 bb0e9774463fb4964067bf70f10cc316afc1c8ed163ff7969b3fd3ae3dc2e937 \
	https://gitlab.postmarketos.org/modem/81voltd/-/archive/v1.2.0/81voltd-v1.2.0.tar.gz LICENSE
