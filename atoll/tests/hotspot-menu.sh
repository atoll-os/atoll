#!/bin/sh
# hotspot-menu.sh [SHELL [VIBEOS_EXTENSION]]: the Hotspot tile's menu (shell-atoll/hotspottoggle.js's HotspotToggle) as
# widgets in a real headless GNOME Shell: what hotspot.js's model puts in it (hotspot-menu.js says which cases), the
# switch, the QR code's image and the entries' answers. hotspot.sh checks the model and the logic without a shell.
# Not checked: libnm, iw and a hotspot (HotspotToggle gets its models from here, not from NetworkManager).
set -eu
here=$(cd "$(dirname "$0")" && pwd)
pkg=$here/..
shell=${1:-gnome-shell}
vibeos=$(cd "${2:-$pkg/../extension}" && pwd)
FAILS=0
echo "$("$shell" --version), the Hotspot tile's menu:"
. "$here/headless-shell.sh"
# a computer's chassis: the phone's parts, the real Hotspot tile among them, are left out, and the test makes its own
CHASSIS=desktop SHELL_MONITOR=360x780
export CHASSIS SHELL_MONITOR
shell_setup
shell_run "$here/hotspot-menu.js"
shell_report
[ $FAILS -eq 0 ] && echo "all ok" || echo "$FAILS failed"
exit $FAILS
