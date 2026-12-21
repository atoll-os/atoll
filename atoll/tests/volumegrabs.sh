#!/bin/sh
# volumegrabs.sh: shell-atoll/volumegrabs.js, the volume keys' grabs made to report the keys' releases
# (volumegrabs-test.js: gjs alone, with stand-ins for the display, the shell's D-Bus service, the window manager and
# the shell's Meta, and gnome-settings-daemon's own media keys' settings). Not checked here: the grabs in a running
# shell, and gnome-settings-daemon's own side of them.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
out=$(gjs -m "$here/volumegrabs-test.js" 2>&1) || { echo "$out"; echo "failed"; exit 1; }
echo "$out"

# the second test needs a real dconf (dconf-service, dconf-gsettings-backend), the daemon's schema and a bus
if ! command -v dbus-run-session >/dev/null ||
    { [ ! -x /usr/libexec/dconf-service ] && [ ! -x /usr/lib/dconf/dconf-service ]; }; then
    echo "no dconf: test K skipped"
    exit 0
fi
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
out=$(XDG_CONFIG_HOME="$tmp/config" XDG_RUNTIME_DIR="$tmp" GSETTINGS_BACKEND=dconf \
    dbus-run-session -- gjs -m "$here/volumegrabs-dconf-test.js" 2>&1) || { echo "$out"; echo "failed"; exit 1; }
echo "$out"
