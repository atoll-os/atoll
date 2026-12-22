#!/bin/sh
# shade-morph.sh [SHELL [VIBEOS_EXTENSION]]: how the quick settings' shade changes its shape between collapsed and expanded
# (shell-atoll/shadelayout.js and shademorph.js, #115), in the atoll mode with shell@atoll running and a virtual touchscreen
# (shade-morph.js says which cases). SHELL must be GNOME Shell Mobile; one without size classes and the panel's pan
# gesture is skipped (77).
#
# The shell runs as on the 6T: a handset (a hostnamed stand-in) at the panel's logical size, 360x780; with SHELL_MONITOR at
# 780x360 in landscape.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
pkg=$here/..
shell=${1:-gnome-shell}
vibeos=$(cd "${2:-$pkg/../extension}" && pwd)
FAILS=0
echo "$("$shell" --version), the shade between collapsed and expanded in the atoll mode:"
. "$here/headless-shell.sh"
export CHASSIS=handset SHELL_MONITOR=${SHELL_MONITOR:-360x780}
shell_setup
shell_run "$here/shade-morph.js"
grep -q ': TEST SKIP' "$t/shell.log" && { echo "  skipped: not GNOME Shell Mobile"; exit 77; }
shell_report
# an exception in the layout or in a frame's callback is only logged
if grep -A6 'JS ERROR' "$t/shell.log"; then
	echo "  FAIL: a JS ERROR in the log"
	FAILS=$((FAILS + 1))
fi
[ $FAILS -eq 0 ] && echo "all ok" || echo "$FAILS failed"
exit $FAILS
