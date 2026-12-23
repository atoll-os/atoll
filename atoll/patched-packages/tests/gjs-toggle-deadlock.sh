#!/bin/sh
# gjs-toggle-deadlock.sh [SECONDS]: does the installed gjs survive a garbage collection that frees D-Bus connections
# while signals arrive (gjs-toggle-deadlock.js says how the two block each other)? Three runs side by side, each on a
# bus of its own, SECONDS each (20 by default). Debian's gjs 1.90.1-1 hangs in the first second.
#   EXPECT=hang  passes if every run hangs instead: run it so against the unpatched package first, or a pass says
#                nothing.
# Needs gjs and dbus-daemon (dbus-run-session).
set -eu

here=$(cd "$(dirname "$0")" && pwd)
secs=${1:-20}
expect=${EXPECT:-survive}
t=$(mktemp -d)
trap 'rm -rf "$t"' EXIT

# one run in its own session bus: exit 137 (killed) if it does not end 15 s after it should have
cat > "$t/run" <<'R'
gjs -m "$1/gjs-toggle-peer.js" server "$3" 2> /dev/null & server=$!
gjs -m "$1/gjs-toggle-peer.js" signals 2> /dev/null & signals=$!
i=0; while [ ! -s "$3" ] && [ $i -lt 100 ]; do sleep 0.1; i=$((i + 1)); done
timeout -s KILL $(($2 + 15)) gjs -m "$1/gjs-toggle-deadlock.js" "$2" "$(cat "$3")" && r=0 || r=$?
kill $server $signals 2> /dev/null || true
exit $r
R
for i in 1 2 3; do
	(r=0; dbus-run-session -- sh "$t/run" "$here" "$secs" "$t/$i.peer" > "$t/$i.log" 2>&1 || r=$?; echo $r > "$t/$i") &
done
wait

fails=0
for i in 1 2 3; do
	case $expect:$(cat "$t/$i") in
	survive:0 | hang:137) echo "  ok: run $i: $(tail -n 2 "$t/$i.log" | tr '\n' ' ')" ;;
	*) echo "  FAIL: run $i, expected to $expect, exit $(cat "$t/$i"):"; tail -n 5 "$t/$i.log"; fails=$((fails + 1)) ;;
	esac
done
[ $fails = 0 ]
