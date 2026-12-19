#!/bin/sh
# shade-tiles.sh [SHELL [VIBEOS_EXTENSION]]: the quick settings' tiles by id (shell-atoll/shadetiles.js, plan phase 1 of
# docs/plans/shade-collapse.md, #115), in the atoll mode with shell@atoll running: the order and hiding the two keys
# say, and the shell's own order and visibility back when the extension is off (shade-tiles.js says which cases). Run
# twice: at the phone's panel size (360x780) and on a large monitor, because the keys apply in every size class.
# SHELL may be GNOME Shell Mobile or Debian's; the check that every built-in toggle has an id runs on the former only.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
pkg=$here/..
shell=${1:-gnome-shell}
vibeos=$(cd "${2:-$pkg/../extension}" && pwd)
FAILS=0
echo "$("$shell" --version), the quick settings' tiles by id:"
. "$here/headless-shell.sh"
for size in 360x780 1920x1080; do
	echo " monitor $size:"
	CHASSIS=handset SHELL_MONITOR=$size
	export CHASSIS SHELL_MONITOR
	shell_setup
	shell_run "$here/shade-tiles.js"
	shell_report
	# one temporary directory per run
	trap - EXIT
	[ -z "$gdm" ] || kill "$gdm" 2>/dev/null || true
	[ -z "$bus" ] || kill "$bus" 2>/dev/null || true
	gdm= bus=
	rm -rf "${t:?}"
done
[ $FAILS -eq 0 ] && echo "all ok" || echo "$FAILS failed"
exit $FAILS
