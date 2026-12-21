#!/bin/sh
# lock-screen-keyboard.sh [SHELL [VIBEOS_EXTENSION]]: the phone's lock screen shows the PIN keypad and no on-screen
# keyboard, or the password entry with the keyboard below it, and nothing of the second under the keyboard
# (lock-screen-keyboard.js says which cases). SHELL must be GNOME Shell Mobile; one without size classes is skipped (77).
# The shell runs as on the 6T: a handset (a hostnamed stand-in) at the panel's logical size, 360x780.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
pkg=$here/..
shell=${1:-gnome-shell}
vibeos=$(cd "${2:-$pkg/../extension}" && pwd)
FAILS=0
echo "$("$shell" --version 2>/dev/null || echo "no $shell"), the lock screen's keypad and keyboard:"
. "$here/headless-shell.sh"
export CHASSIS=handset SHELL_MONITOR=360x780
shell_setup
shell_run "$here/lock-screen-keyboard.js"
grep -q ': TEST SKIP' "$t/shell.log" && { echo "  skipped: not GNOME Shell Mobile"; exit 77; }
shell_report
[ $FAILS -eq 0 ] && echo "all ok" || echo "$FAILS failed"
exit $FAILS
