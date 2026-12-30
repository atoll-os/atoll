#!/bin/sh
# test.sh [DIR]: installs the package from DIR (build.sh's OUTDIR) with only what it depends on and starts Vocalis on
# Xvfb. It must show a window, log no JavaScript error and load Priel. Then it records a tone that a sound server
# without any device makes: killed after 4 s, it must leave a file that has sound in it; ended with "S", one that has a
# length. No microphone and no loudspeaker is touched. Runs as root INSIDE a fresh debian:sid container.
set -eu
dir=$(cd "${1:-out}" && pwd)
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq --no-install-recommends "$dir"/priel/libpriel-0-0_*.deb "$dir"/priel/gir1.2-priel-0_*.deb \
	"$dir"/vocalis_*_all.deb
dpkg -l vocalis gir1.2-priel-0 | grep -c '^ii' | grep -qx 2
# only now, so that they cannot stand in for a missing dependency of the package
apt-get install -y -qq --no-install-recommends xvfb xauth dbus-daemon xdotool pulseaudio gstreamer1.0-tools \
	gstreamer1.0-plugins-base-apps

grep -q '^X-Purism-FormFactor=.*Mobile;' /usr/share/applications/app.drey.Vocalis.desktop ||
	{ echo "test.sh: the phone's app grid would hide it" >&2; exit 1; }

cat > /tmp/start.sh <<'S'
set -eu
export XDG_RUNTIME_DIR=/tmp/run
mkdir -p -m 700 "$XDG_RUNTIME_DIR"
pulseaudio -n --daemonize=yes --exit-idle-time=-1 --load="module-null-sink sink_name=nothing" \
	--load="module-null-sink sink_name=tone" \
	--load=module-native-protocol-unix 2> /dev/null
# not module-sine-source: its sound comes in blocks of 2 s, and the last one would be missing
gst-launch-1.0 -q audiotestsrc is-live=true ! pulsesink device=tone > /dev/null 2>&1 &
export PULSE_SOURCE=tone.monitor PULSE_SINK=nothing
d=$HOME/.local/share/app.drey.Vocalis
die() { echo "test.sh: $*"; cat /tmp/vocalis.log; exit 1; }
start() {
	vocalis >> /tmp/vocalis.log 2>&1 &
	pid=$!
	i=0
	until w=$(xdotool search --onlyvisible --pid "$pid" 2> /dev/null | tail -1) && [ -n "$w" ]; do
		i=$((i + 1))
		[ "$i" -lt 60 ] && kill -0 "$pid" 2> /dev/null || die "no window"
		sleep 0.5
	done
	sleep 1
	xdotool windowfocus "$w"
	grep -q libpriel-0 "/proc/$pid/maps" || die "Priel is not loaded"
}
# the one file that is not in the list of those before
new() { ls "$d" | grep -vxF "${1:--}"; }

start
xdotool key ctrl+r
sleep 4
kill -9 "$pid"
one=$(new) || die "nothing was recorded"
[ "$(stat -c %s "$d/$one")" -gt 2000 ] || die "killed after 4 s: $(stat -c %s "$d/$one") bytes"
gst-discoverer-1.0 "$d/$one" | grep -q 'audio' || die "killed after 4 s: no sound in the file"
echo "test.sh: killed while it recorded, $(stat -c %s "$d/$one") bytes are there"

start
xdotool key ctrl+r
sleep 3
xdotool key s
sleep 1.5
two=$(new "$one") || die "no second recording"
gst-discoverer-1.0 "$d/$two" | grep -qE 'Duration: 0:00:0[2-4]' || die "the length of the recording: $(gst-discoverer-1.0 "$d/$two" | grep Duration)"
kill -0 "$pid" || die "Vocalis ended"
kill "$pid"
echo "test.sh: recorded, $(gst-discoverer-1.0 "$d/$two" | grep Duration)"
S
GDK_BACKEND=x11 GSK_RENDERER=cairo GTK_A11Y=none LC_ALL=C.UTF-8 \
	xvfb-run -a dbus-run-session -- sh /tmp/start.sh
if grep -qE 'JS ERROR|CRITICAL|Error:' /tmp/vocalis.log; then
	cat /tmp/vocalis.log
	echo "test.sh: errors in the log" >&2
	exit 1
fi
echo "test.sh: Vocalis $(dpkg-query -W -f '${Version}' vocalis) works, with Priel"
