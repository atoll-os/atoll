#!/bin/sh
# volumegrabs.sh: shell-atoll/volumegrabs.js, the volume keys' grabs made to report the keys' releases
# (volumegrabs-test.js: gjs alone, with stand-ins for the display, the shell's D-Bus service, the window manager and
# the shell's Meta, and gnome-settings-daemon's own media keys' settings). Not checked here: the grabs in a running
# shell, and gnome-settings-daemon's own side of them.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
out=$(gjs -m "$here/volumegrabs-test.js" 2>&1) || { echo "$out"; echo "failed"; exit 1; }
echo "$out"
