#!/bin/sh
# shade-frames.sh [SECONDS]: frame times of the running session while a person pulls the shade (30 s by default). It needs
# no password, no unsafe mode and no restart: shell@atoll's framelog part writes every burst of frames to the journal while
# $XDG_RUNTIME_DIR/vibeos-frame-log exists; this makes that file, reads the journal and removes the file again. It does not
# move the shade: nothing outside the shell can without unsafe mode. From a computer:
#   ssh PHONE sh -s 30 < atoll/tests/shade-frames.sh
# Open the shade before it starts, then pull it down and push it up without a pause: a finger that rests for 100 ms ends a
# burst. The log takes everything the screen draws, so leave the rest alone meanwhile.
set -eu
export LC_ALL=C
seconds=${1:-30}
case $seconds in '' | *[!0-9]*) echo "usage: shade-frames.sh [SECONDS]" >&2; exit 2 ;; esac
uid=$(id -u)
flag=${XDG_RUNTIME_DIR:-/run/user/$uid}/vibeos-frame-log
[ ! -e "$flag" ] || { echo "$flag is there already: another measurement runs, or remove it" >&2; exit 1; }

since=$(date +%s)
frames() { journalctl -q -o cat --since "@$since" "_UID=$uid" | grep 'vibeos: frames: ' || true; }
trap 'rm -f "$flag"' EXIT
trap 'exit 1' INT TERM HUP
: > "$flag"
i=0
until frames | grep -q 'frames: logging'; do
	i=$((i + 1))
	[ $i -lt 10 ] || {
		echo "the shell does not say that it logs: shell@atoll or its framelog part is off, or this user may not read the journal" >&2
		exit 1
	}
	sleep 0.5
done
echo "pull the shade now, for $seconds s"
sleep "$seconds"
rm -f "$flag"
# the last burst is written as the log stops
sleep 1

# N in MS ms, interval mean A p95 B max C ms, M missed (refresh R ms), paint mean P max Q ms
frames | sed -n 's/.*vibeos: frames: \([0-9].*\)/\1/p' | awk '
	{
		print "  " $0
		bursts++; n += $1; ms += $3
		for (i = 1; i <= NF; i++) {
			if ($i == "missed") missed += $(i - 1)
			if ($i == "(refresh") refresh = $(i + 1)
			if ($i == "max" && !seen[NR]++ && $(i + 1) + 0 > worst) worst = $(i + 1) + 0
		}
	}
	END {
		if (!bursts) { print "no frames: was the shade moved?"; exit 1 }
		intervals = n - bursts
		printf "%d bursts, %d frames: mean interval %.1f ms (refresh %s ms), %d missed (%.1f %%), longest %.1f ms\n",
			bursts, n, ms / intervals, refresh, missed, 100 * missed / intervals, worst
	}'
