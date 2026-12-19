#!/bin/sh
# screenshotchord.sh: shell-atoll/screenshotchord.js (the chord's timing decision) and accelerators.js (the shared wrap
# of the shell's accelerator forwarding), with stand-ins for the clock and the shell's service. Not checked here: the
# keys and the screenshot in a running shell, and a phone (a phone measurement).
set -eu
here=$(cd "$(dirname "$0")" && pwd)
out=$(gjs -m "$here/screenshotchord-test.js" 2>&1) || { echo "$out"; echo "failed"; exit 1; }
echo "$out"
