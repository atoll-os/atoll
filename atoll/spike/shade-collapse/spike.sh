#!/bin/sh
# spike.sh [SHELL [VIBEOS_EXTENSION]]: the throw-away spike of #115's phase 2 (spike.js says what it measures), in the
# atoll mode at 360x780 with a virtual touchscreen, like atoll/tests/quicksettings-pull.sh. G_RESOURCE_OVERLAYS, if set,
# is handed to the shell (to run another commit's js/ on a built binary). See SPIKE.md.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
pkg=$here/../..
shell=${1:-gnome-shell}
vibeos=$(cd "${2:-$pkg/../extension}" && pwd)
FAILS=0
echo "$("$shell" --version), the shade spike:"
hs=$(mktemp)
sed "s#env -i PATH=#env -i \${G_RESOURCE_OVERLAYS:+G_RESOURCE_OVERLAYS=\$G_RESOURCE_OVERLAYS} PATH=#" \
	"$pkg/tests/headless-shell.sh" > "$hs"
. "$hs"
rm -f "$hs"
export CHASSIS=handset SHELL_MONITOR=${SHELL_MONITOR:-360x780}
shell_setup
shell_run "$here/spike.js"
shell_report
grep 'JS ERROR\|JS WARNING\|Gjs-CRITICAL\|GLib-GObject-CRITICAL\|GLib-GObject-WARNING' "$t/shell.log" | head -20 || true
[ $FAILS -eq 0 ] && echo "all ok" || echo "$FAILS failed"
exit $FAILS
