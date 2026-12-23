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
for b in pipewire pipewire-pulse wireplumber pw-cli pw-cat pw-metadata pactl setpriv cc; do
	command -v "$b" > /dev/null || { echo "role-volumes-shell.sh: no $b here" >&2; exit 2; }
done
echo "$("$shell" --version), the volume slider and keys:"
. "$here/headless-shell.sh"
CHASSIS=handset SHELL_MONITOR=360x780 SHELL_TIMEOUT=120
export CHASSIS SHELL_MONITOR SHELL_TIMEOUT
one() {
	echo " $1 atoll-phone:"
	shell_setup
	if [ "$1" = with ]; then
		# atoll-phone's files for WirePlumber, where its .install file puts them
		grep usr/share/wireplumber "$pkg/debian/atoll-phone.install" | while read -r file dir; do
			mkdir -p "$t/${dir#usr/}" && cp "$pkg/$file" "$t/${dir#usr/}/"
		done
	fi
	# shellcheck disable=SC2046
	cc -Wall -o "$t/bin/card" "$here/media-volume-card.c" $(pkg-config --cflags --libs libpipewire-0.3)
	mkdir -p "$t/config/wireplumber/wireplumber.conf.d"
	cat > "$t/config/wireplumber/wireplumber.conf.d/99-test.conf" <<- 'EOF'
		wireplumber.profiles = { main = {
		  monitor.alsa = disabled, monitor.alsa-midi = disabled, monitor.bluez = disabled, monitor.bluez-midi = disabled
		  monitor.v4l2 = disabled, monitor.libcamera = disabled
		} }
	EOF
	echo "$1" > "$t/run/case"
	cat > "$t/bin/wp" <<- EOF
		#!/bin/sh
		echo \$\$ > $t/run/wp.pid
		XDG_STATE_HOME=$t/state exec wireplumber >> $t/wireplumber.log 2>&1
	EOF
	cat > "$t/bin/sink" <<- 'EOF'
		#!/bin/sh
		# sink NAME DEVICE PRIORITY
		card=$(pw-dump | python3 -I -c 'import json, sys
		for o in json.load(sys.stdin):
		    if ((o.get("info") or {}).get("props") or {}).get("device.name") == "built-in": print(o["id"])')
		pw-cli create-node adapter "{ factory.name = support.null-audio-sink node.name = $1 media.class = Audio/Sink
			audio.position = [ FL FR ] object.linger = true priority.session = $3 device.api = alsa device.id = $card
			card.profile.device = $2 device.routes = 1 }"
	EOF
	cat > "$t/bin/sound" <<- EOF
		#!/bin/sh
		pipewire > $t/pipewire.log 2>&1 &
		until test -S \$XDG_RUNTIME_DIR/pipewire-0; do sleep 0.1; done
		pipewire-pulse > $t/pulse.log 2>&1 &
		$t/bin/wp &
		mkfifo $t/fifo; sleep 600 > $t/fifo &
		$t/bin/card built-in < $t/fifo > $t/card.log 2>&1 &
		sleep 1.5
		$t/bin/sink speaker 0 1000; $t/bin/sink headphones 1 900
		sleep 0.5
		pactl set-sink-volume speaker 50%
	EOF
	chmod +x "$t/bin/"*
	shell_run "$here/role-volumes-shell.js" "ATOLL_TEST_BIN=$t/bin; export ATOLL_TEST_BIN; $t/bin/sound > /dev/null 2>&1"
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
