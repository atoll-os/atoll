#!/bin/sh
# idleinhibit.sh: shell-atoll/idleinhibit.js, the phone's media wakelock: the phone stays awake while something plays,
# as Android's media wakelock does (idleinhibit-test.js: gjs alone, with a stand-in gnome-session and a real MPRIS
# player on a bus of the test's own, dbus-run-session).
#
# Not checked here: the part in a running shell, GNOME Shell's own MPRIS source (the test's source reads the bus the
# same way), gnome-session and gsd-power themselves, and a phone that stays awake with the screen off (a phone
# measurement).
set -eu
here=$(cd "$(dirname "$0")" && pwd)
t=$(mktemp -d)
trap 'rm -rf "${t:?}"' EXIT
mkdir -m 700 "$t/run" "$t/home"
out=$(GIO_USE_VFS=local XDG_RUNTIME_DIR="$t/run" HOME="$t/home" XDG_CONFIG_HOME="$t/home/.config" \
    XDG_CACHE_HOME="$t/home/.cache" XDG_DATA_HOME="$t/home/.local/share" \
    dbus-run-session -- gjs -m "$here/idleinhibit-test.js" 2>&1) || { echo "$out"; echo "failed"; exit 1; }
echo "$out"
