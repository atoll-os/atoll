#!/bin/sh
# shade-collapse.sh [SHELL [VIBEOS_EXTENSION]]: the quick settings' shade in two stages, collapsed and expanded
# (shell-atoll/shadecollapse.js, #115), in the atoll mode with shell@atoll running and a virtual touchscreen
# (shade-collapse.js says which cases). SHELL must be GNOME Shell Mobile; one without size classes and the panel's pan
# gesture is skipped (77).
#
# The shell runs as on the 6T: a handset (a hostnamed stand-in) at the panel's logical size, 360x780. With
# SHELL_MONITOR at a desktop's size the script checks that the part stays off.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
pkg=$here/..
shell=${1:-gnome-shell}
vibeos=$(cd "${2:-$pkg/../extension}" && pwd)
FAILS=0
echo "$("$shell" --version), the shade collapsed and expanded in the atoll mode:"
. "$here/headless-shell.sh"
export CHASSIS=handset SHELL_MONITOR=${SHELL_MONITOR:-360x780}
shell_setup
shell_run "$here/shade-collapse.js"
grep -q ': TEST SKIP' "$t/shell.log" && { echo "  skipped: not GNOME Shell Mobile"; exit 77; }
shell_report
[ $FAILS -eq 0 ] && echo "all ok" || echo "$FAILS failed"
exit $FAILS
