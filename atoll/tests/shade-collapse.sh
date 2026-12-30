#!/bin/sh
# shade-collapse.sh [SHELL]: the quick settings' shade in two stages, collapsed and expanded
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
FAILS=0
echo "$("$shell" --version), the shade collapsed and expanded in the atoll mode:"
. "$here/headless-shell.sh"
export CHASSIS=handset SHELL_MONITOR=${SHELL_MONITOR:-360x780}
shell_setup
# GNOME Settings stands in: every page that is opened is a line in $t/opened, from a panel's desktop file or launch-panel
mkdir -p "$t/share/applications"
: > "$t/opened"
cp "$here/settings-standin.js" "$t/"
printf '[Desktop Entry]\nType=Application\nName=Settings\nExec=true\n' > "$t/share/applications/org.gnome.Settings.desktop"
printf '[Desktop Entry]\nType=Application\nName=Wi-Fi\nNoDisplay=true\nExec=sh -c "echo file:wifi >> %s"\n' "$t/opened" \
	> "$t/share/applications/gnome-wifi-panel.desktop"
shell_run "$here/shade-collapse.js" "gjs -m '$t/settings-standin.js' '$t/opened' &"
grep -q ': TEST SKIP' "$t/shell.log" && { echo "  skipped: not GNOME Shell Mobile"; exit 77; }
shell_report
[ $FAILS -eq 0 ] && echo "all ok" || echo "$FAILS failed"
exit $FAILS
