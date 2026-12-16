#!/bin/sh
# privacy.sh: shell-atoll/privacy.js, Settings' Microphone and Camera switches mirrored into the permission store
# (privacy-test.js: gjs alone, with a stand-in for the store's D-Bus service and the shell's own settings). Not
# checked here: the store itself, the WirePlumber script that watches it, and the switches in GNOME's Settings.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
out=$(gjs -m "$here/privacy-test.js" 2>&1) || { echo "$out"; echo "failed"; exit 1; }
echo "$out"
