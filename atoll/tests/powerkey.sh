#!/bin/sh
# powerkey.sh: shell-atoll/powerkey.js, the power key on a dark screen (powerkey-test.js: gjs alone, with stand-ins for
# the panel, the clock and the power key, and DisplayPanel on a stand-in mutter DisplayConfig, dbus-run-session).
# Not checked here: the key in a running shell, mutter's own DisplayConfig, gsd-media-keys and gsd-power themselves,
# and a phone that wakes with one press (a phone measurement).
set -eu
here=$(cd "$(dirname "$0")" && pwd)
t=$(mktemp -d)
trap 'rm -rf "${t:?}"' EXIT
mkdir -m 700 "$t/run" "$t/home"
out=$(GIO_USE_VFS=local XDG_RUNTIME_DIR="$t/run" HOME="$t/home" dbus-run-session -- gjs -m "$here/powerkey-test.js" 2>&1) ||
    { echo "$out"; echo "failed"; exit 1; }
echo "$out"
