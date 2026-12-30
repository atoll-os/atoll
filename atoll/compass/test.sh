#!/bin/sh
# test.sh [DIR]: installs the package from DIR (build.sh's OUTDIR) with only what it depends on and runs the app's own
# window tests against it: a headless mutter, and python-dbusmock in the place of iio-sensor-proxy and GeoClue. They
# check the heading, its turn with the screen, that the sensor is let go when the window is not seen, and what a
# screen reader gets. Runs as root INSIDE a fresh debian:sid container. No sensor is read.
set -eu
dir=$(cd "${1:-out}" && pwd)
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq --no-install-recommends "$dir"/atoll-compass_*_all.deb
# only now, so that they cannot stand in for a missing dependency of the package
apt-get install -y -qq --no-install-recommends xz-utils locales dbus-daemon mutter at-spi2-core python3-gi python3-dbus \
	python3-dbusmock gir1.2-atspi-2.0 desktop-file-utils
printf 'en_US.UTF-8 UTF-8\nde_DE.UTF-8 UTF-8\n' > /etc/locale.gen
locale-gen > /dev/null

desktop-file-validate /usr/share/applications/eu.jumplink.Compass.desktop
grep -q '^X-Purism-FormFactor=.*Mobile;' /usr/share/applications/eu.jumplink.Compass.desktop ||
	{ echo "test.sh: the phone's app grid would hide it" >&2; exit 1; }

t=$(mktemp -d)
tar -xf "$dir"/atoll-compass_*.orig.tar.xz -C "$t" --strip-components=1
COMPASS_COMMAND=atoll-compass "$t/tests/window/run.sh" > "$t/log" 2>&1 || true
grep -E '^(ok|FAIL) ' "$t/log" || true
want=$(python3 -B "$t/tests/window/window_test.py" --list | wc -l)
got=$(grep -c '^ok ' "$t/log" || true)
[ "$want" -gt 0 ] && [ "$got" = "$want" ] || { cat "$t/log"; echo "test.sh: $got of $want window tests passed" >&2; exit 1; }
rm -rf "$t"
echo "test.sh: Compass $(dpkg-query -W -f '${Version}' atoll-compass), $got window tests passed"
