#!/bin/sh
# stayawake.sh: shell-atoll/stayawake.js, the reasons that keep the phone awake (stayawake-test.js: gjs alone, on a bus
# of its own with real MPRIS players, and stand-ins for the clock, gnome-session, logind, the tile, the power key and the
# lock screen). stayawake-shell.sh has the tile's part in a running shell. Not checked here: gnome-session, gsd-power
# and logind themselves, and a phone that stays awake (a phone measurement).
set -eu
here=$(cd "$(dirname "$0")" && pwd)
t=$(mktemp -d)
trap 'rm -rf "${t:?}"' EXIT
out=$(GIO_USE_VFS=local XDG_RUNTIME_DIR="$t" HOME="$t" dbus-run-session -- sh -c \
    'DBUS_SYSTEM_BUS_ADDRESS=$DBUS_SESSION_BUS_ADDRESS exec gjs -m "$0"' "$here/stayawake-test.js" 2>&1) ||
    { echo "$out"; echo "failed"; exit 1; }
echo "$out"
