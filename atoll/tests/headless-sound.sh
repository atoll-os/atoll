# headless-sound.sh, sourced after headless-shell.sh by the tests that need sound in the headless shell
# (role-volumes-shell.sh, outputs-shell.sh): a PipeWire, pipewire-pulse and WirePlumber of the test's own and a made-up
# sound card (media-volume-card.c) with the sinks "speaker" and "headphones".
#
#   sound_setup POLICY      after shell_setup: writes it all to $t. POLICY "with": atoll-phone's sound policy too
#   shell_run SCRIPT "$sound_start"
#                           starts it before the shell. $ATOLL_TEST_BIN has what the script may run then: wp (WirePlumber
#                           again), sink NAME DEVICE PRIORITY [CARD], card NAME KIND DESCRIPTION (another one, media-volume-card.c);
#                           a line written to the pipe $ATOLL_TEST_BIN/../fifo is one for the card "built-in"
for b in pipewire pipewire-pulse wireplumber pw-cli pw-cat pw-metadata pactl setpriv cc; do
	command -v "$b" > /dev/null || { echo "$(basename "$0"): no $b here" >&2; exit 2; }
done
sound_setup() {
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
		# sink NAME DEVICE PRIORITY [CARD]
		card=$(pw-dump | python3 -I -c 'import json, sys
		for o in json.load(sys.stdin):
		    if ((o.get("info") or {}).get("props") or {}).get("device.name") == sys.argv[1]: print(o["id"])' "${4:-built-in}")
		pw-cli create-node adapter "{ factory.name = support.null-audio-sink node.name = $1 media.class = Audio/Sink
			audio.position = [ FL FR ] object.linger = true priority.session = $3 device.api = alsa device.id = $card
			card.profile.device = $2 device.routes = 1 }"
	EOF
	cat > "$t/bin/sound" <<- EOF
		#!/bin/sh
		pipewire > $t/pipewire.log 2>&1 &
		until pw-cli info 0 > /dev/null 2>&1; do sleep 0.1; done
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
	sound_start="ATOLL_TEST_BIN=$t/bin; export ATOLL_TEST_BIN; $t/bin/sound > /dev/null 2>&1"
}
