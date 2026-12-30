#!/bin/sh
# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: The Atoll authors
#
# libssc-accuracy.sh TREE PATCHES: libssc's compass says how far its heading can be trusted (patches/libssc/). TREE is
# the patched source (dpkg-source -x of the package build.sh made), PATCHES the folder with the patch. Reports made up here go to
# the compass's own code, with gcc's address sanitizer. The same without the patch has to have no accuracy, or the test
# is blind. Then libssc's own tests with its made-up sensor core, where the kernel has QRTR: a container without the
# module skips them, and says so. Needs gcc, meson, patch and libssc's build dependencies.
set -eu

here=$(cd "$(dirname "$0")" && pwd)
tree=$(cd "${1:?usage: libssc-accuracy.sh TREE PATCHES}" && pwd)
patches=$(cd "${2:?usage: libssc-accuracy.sh TREE PATCHES}" && pwd)
t=$(mktemp -d)
trap 'rm -rf "${t:?}"' EXIT

# build NAME: the test program with the source in $t/NAME
build() {
	(cd "$t/$1/data" && protoc-c --c_out="$t/$1/src" ./*.proto)
	# the files come from the tree's own list, but the compass, which the program takes in
	set -- "$1" $(ls "$t/$1"/src/*.c | grep -v 'libssc-cli\.c$\|libssc-sensor-compass\.c$')
	n=$1; shift
	gcc -g -O1 -Wall -Wno-unused-function -fsanitize=address,undefined -fno-sanitize-recover=undefined \
		-I "$t/$n/src" -o "$t/$n/run" "$here/libssc-accuracy.c" "$@" \
		$(pkg-config --cflags --libs qmi-glib libprotobuf-c gio-2.0) -lm
}
for n in new old; do
	mkdir "$t/$n"
	cp -r "$tree/src" "$tree/data" "$tree/mocking" "$tree/tests" "$t/$n/"
done
patch -s -R -d "$t/old" -p1 < "$patches/atoll-compass-accuracy.patch"
build new & a=$!
build old & b=$!
wait $a; wait $b

rc=0; G_DEBUG=fatal-warnings "$t/old/run" || rc=$?
[ $rc = 3 ] || { echo "  FAIL: without the patch: exit $rc, so the test is blind"; exit 1; }
echo "  ok: without the patch there is no accuracy"
G_DEBUG=fatal-warnings "$t/new/run"

if python3 -c 'import socket; socket.socket(socket.AF_QIPCRTR, socket.SOCK_DGRAM, 0)' 2> /dev/null; then
	meson setup "$t/build" "$tree" > "$t/log" 2>&1 && meson compile -C "$t/build" >> "$t/log" 2>&1 || { tail -30 "$t/log"; exit 1; }
	meson test -C "$t/build" --timeout-multiplier 3 > "$t/log" 2>&1 || { tail -60 "$t/log"; exit 1; }
	grep -E '^ *[0-9]+/[0-9]+' "$t/log"
	grep -q 'tests-compass *OK' "$t/log" || { echo "  FAIL: libssc's own compass test did not run"; exit 1; }
else
	echo "  skipped: libssc's own tests, this kernel has no QRTR"
fi
echo PASS
