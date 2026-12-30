#!/bin/sh
# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: The Atoll authors
#
# iio-compass.sh [DAEMON]: iio-sensor-proxy tells applications how far the compass can be trusted (patches/iio-sensor-proxy/):
# with a libssc that says so and with one that does not, only those that claimed the compass, and "unknown" once nobody
# measures. EXPECT=none: a build without the patch, which must have no such property. DAEMON is the installed one by default;
# it needs the SSC drivers, which Debian builds for arm64 only. A stand-in takes the place of libssc's compass.
# Needs gcc, pkg-config, libglib2.0-dev, umockdev, gir1.2-umockdev-1.0, python3-dbusmock and python3-gi. Takes a few seconds.
set -eu

here=$(cd "$(dirname "$0")" && pwd)
daemon=${1:-/usr/libexec/iio-sensor-proxy}
ldd "$daemon" | grep -q 'libssc\.so' || { echo "iio-compass.sh: $daemon has no SSC drivers" >&2; exit 1; }
t=$(mktemp -d)
trap 'rm -rf "${t:?}"' EXIT
gcc -g -Wall -shared -fPIC -o "$t/standin.so" "$here/iio-compass-libssc.c" $(pkg-config --cflags --libs gio-2.0)
STANDIN=$t/standin.so timeout 120 umockdev-wrapper python3 "$here/iio-compass.py" "$daemon" "${EXPECT:-patched}"
