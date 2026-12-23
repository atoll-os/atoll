#!/bin/sh
# location-tile.sh [SHELL]: the Location tile (shell-atoll/locationtile.js) in a headless GNOME Shell in the atoll mode, with
# the shell's own GeoClue agent and a stand-in GeoClue on the test's system bus (location-tile-geoclue.js):
# location-tile.js says which cases. Run twice: with GeoClue, on a phone's chassis, and without it, where there is no
# tile. Not checked: the real GeoClue, a position, the per-app dialog (the shell's own).
set -eu
here=$(cd "$(dirname "$0")" && pwd)
pkg=$here/..
shell=${1:-gnome-shell}
FAILS=0
echo "$("$shell" --version), the Location tile:"
. "$here/headless-shell.sh"
CHASSIS=handset SHELL_MONITOR=360x780
export CHASSIS SHELL_MONITOR
# one WITH: a shell of its own; the two run side by side
one() {
	echo " with $1:"
	shell_setup
	if [ "$1" = geoclue ]; then
		DBUS_SYSTEM_BUS_ADDRESS="unix:path=$t/run/system_bus" gjs -m "$here/location-tile-geoclue.js" > "$t/geoclue.log" 2>&1 &
		geoclue=$!
		# shell_setup's, and the stand-in
		trap 'set +e; for p in $geoclue $gdm $bus; do kill "$p" 2>/dev/null; done; rm -rf "${t:?}"' EXIT
		i=0
		until grep -q ready "$t/geoclue.log"; do
			i=$((i + 1))
			[ $i -lt 300 ] && kill -0 "$geoclue" 2>/dev/null || { echo "no GeoClue stand-in: $(cat "$t/geoclue.log")" >&2; exit 1; }
			sleep 0.1
		done
	fi
	shell_run "$here/location-tile.js"
	shell_report
	exit $FAILS
}
out=$(mktemp -d)
trap 'rm -rf "${out:?}"' EXIT
(one geoclue) > "$out/with" 2>&1 &
with=$!
(one nothing) > "$out/without" 2>&1 &
without=$!
wait $with || FAILS=$((FAILS + 1))
wait $without || FAILS=$((FAILS + 1))
cat "$out/with" "$out/without"
[ $FAILS -eq 0 ] && echo "all ok" || echo "$FAILS failed"
exit $FAILS
