#!/bin/sh
# proximity.sh: shell-atoll/proximity.js, the screen at the ear during a call: dark and deaf while the phone is near,
# back when it is away, the sensor claimed only during a call (proximity-test.js: gjs alone, with stand-ins for
# ModemManager, iio-sensor-proxy, callaudiod and mutter's DisplayConfig on a bus of the test's own, dbus-run-session,
# and for the shell's mixer).
#
# Not checked here: the part in a running shell, the deaf touch screen (the stage's events), a real sensor and its
# polkit claim, gnome-settings-daemon's reaction to a touch on a dark panel, a headset, and a real call (all phone
# measurements).
set -eu
here=$(cd "$(dirname "$0")" && pwd)
t=$(mktemp -d)
trap 'rm -rf "${t:?}"' EXIT
mkdir -m 700 "$t/run" "$t/home"
out=$(GIO_USE_VFS=local XDG_RUNTIME_DIR="$t/run" HOME="$t/home" XDG_CONFIG_HOME="$t/home/.config" \
    XDG_CACHE_HOME="$t/home/.cache" XDG_DATA_HOME="$t/home/.local/share" \
    dbus-run-session -- gjs -m "$here/proximity-test.js" 2>&1) || { echo "$out"; echo "failed"; exit 1; }
echo "$out"
