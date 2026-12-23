#!/bin/sh
# stayawake-shell.sh SHELL: the reasons to stay awake (shell-atoll/stayawake.js) in a running GNOME
# Shell Mobile: the media players and the hotspot reach the part, and the power key, pressed on a virtual keyboard, locks
# the phone at once (stayawaketoggle.js's lock()). stayawake-shell.js says which cases. Not checked:
# gnome-session and gsd-power (the test turns the panel off in its place), a hotspot, and a phone that stays awake.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
pkg=$here/..
shell=${1:-gnome-shell}
FAILS=0
echo "$("$shell" --version), the reasons to stay awake and the power key:"
. "$here/headless-shell.sh"
# as the phone has it, for the shade's edit mode
export CHASSIS=handset SHELL_MONITOR=360x780
shell_setup
shell_run "$here/stayawake-shell.js"
shell_report
[ $FAILS -eq 0 ] && echo "all ok" || echo "$FAILS failed"
exit $FAILS
