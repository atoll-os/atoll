#!/bin/sh
# callpause.sh: shell-atoll/callpause.js, what plays is paused for a phone call and plays on after it (callpause-test.js:
# gjs alone, on a bus of its own with real MPRIS players, and stand-ins for ModemManager, GNOME Calls and the clock).
# stayawake-shell.sh has the part in a running shell, also locked. Not checked here: a real call, a real player and the
# sound card's change of profile (phone measurements).
set -eu
here=$(cd "$(dirname "$0")" && pwd)
t=$(mktemp -d)
trap 'rm -rf "${t:?}"' EXIT
out=$(GIO_USE_VFS=local XDG_RUNTIME_DIR="$t" HOME="$t" dbus-run-session -- sh -c \
    'DBUS_SYSTEM_BUS_ADDRESS=$DBUS_SESSION_BUS_ADDRESS exec gjs -m "$0"' "$here/callpause-test.js" 2>&1) ||
    { echo "$out"; echo "failed"; exit 1; }
echo "$out"
