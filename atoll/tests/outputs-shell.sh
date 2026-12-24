#!/bin/sh
# outputs-shell.sh [SHELL]: where sound plays, chosen behind the volume slider's arrow (shell-atoll/outputs.js), in a
# headless GNOME Shell in the atoll mode, 360 px wide, with a sound card and sound servers of the test's own
# (headless-sound.sh) and atoll-phone's sound policy. outputs-shell.js says which cases. The Bluetooth devices are made-up
# cards with the ports and profiles PipeWire gives one. Not here: a real Bluetooth or USB headset.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
pkg=$here/..
shell=${1:-gnome-shell}
FAILS=0
echo "$("$shell" --version), the list of outputs:"
. "$here/headless-shell.sh"
. "$here/headless-sound.sh"
# Debian's shade is a computer's, wider than 360 px by itself: there the caller sets a wider SHELL_MONITOR
CHASSIS=handset SHELL_MONITOR=${SHELL_MONITOR:-360x780} SHELL_TIMEOUT=120
export CHASSIS SHELL_MONITOR SHELL_TIMEOUT
shell_setup
sound_setup with
shell_run "$here/outputs-shell.js" "$sound_start"
shell_report
# the part starts twice there: with the shell, when the quick settings are being made, and again after the unlocking
if grep -q "outputs\.js:\|Atoll: outputs" "$t/shell.log"; then echo "  FAIL no error of the part"; FAILS=$((FAILS + 1))
else echo "  PASS no error of the part"; fi
[ $FAILS -eq 0 ] && echo "all ok" || { grep -A 6 "outputs\|JS ERROR" "$t/shell.log" | head -n 40; echo "$FAILS failed"; }
exit $FAILS
