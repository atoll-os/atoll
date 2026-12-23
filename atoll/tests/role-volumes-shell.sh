#!/bin/sh
# role-volumes-shell.sh [SHELL]: the volume slider and the volume keys (shell-atoll/rolevolumes.js) in a headless
# GNOME Shell in the atoll mode, with a PipeWire, pipewire-pulse and WirePlumber of the test's own and a made-up sound card
# (media-volume-card.c). Run twice, side by side: with atoll-phone's sound policy, and without it, as on a computer, where
# nothing of the shell may be changed. role-volumes-shell.js says which cases. Not here: gnome-settings-daemon itself.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
pkg=$here/..
shell=${1:-gnome-shell}
FAILS=0
echo "$("$shell" --version), the volume slider and keys:"
. "$here/headless-shell.sh"
. "$here/headless-sound.sh"
CHASSIS=handset SHELL_MONITOR=360x780 SHELL_TIMEOUT=120
export CHASSIS SHELL_MONITOR SHELL_TIMEOUT
one() {
	echo " $1 atoll-phone:"
	shell_setup
	sound_setup "$1"
	shell_run "$here/role-volumes-shell.js" "$sound_start"
	shell_report
	if [ "$1" = with ]; then
		monitor=$(cat "$t/run/monitor.pid" 2> /dev/null) || monitor=
		sleep 0.5
		# a container may have nobody who takes a zombie away
		if [ -n "$monitor" ] && ! grep -s '^State:' "/proc/$monitor/status" | grep -qv '[ZX] ('; then echo "  PASS the shell's process ends with it"
		else echo "  FAIL the shell's process ends with it: '$monitor'"; FAILS=$((FAILS + 1)); fi
	fi
	[ $FAILS -eq 0 ] || {
		grep -A 6 "role volumes\|JS ERROR" "$t/shell.log" | head -n 40
		grep "volume" "$t/wireplumber.log" | tail -n 15
	}
	exit $FAILS
}
out=$(mktemp -d)
trap 'rm -rf "${out:?}"' EXIT
(one with) > "$out/with" 2>&1 &
with=$!
(one without) > "$out/without" 2>&1 &
without=$!
wait $with || FAILS=$((FAILS + 1))
wait $without || FAILS=$((FAILS + 1))
cat "$out/with" "$out/without"
[ $FAILS -eq 0 ] && echo "all ok" || echo "$FAILS failed"
exit $FAILS
