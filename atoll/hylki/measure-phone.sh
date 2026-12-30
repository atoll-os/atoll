#!/bin/sh
# measure-phone.sh: what Hylki costs on a phone while its window is closed. Run on the phone, as its user. It only reads:
# nothing is started, played, recorded or sent.
#   measure-phone.sh         50 s: memory, processor time and wake-ups of Hylki's processes, and the battery's draw
#   measure-phone.sh night   says what the battery lost since the last "night" call, and starts anew: call it in the evening
#                            with the charger off, and in the morning. One night with Hylki in the background, one after
#                            `pkill -x hylki`, is a comparison
# SECONDS_TO_WATCH: another time than 40 s (a test).
set -eu
watch=${SECONDS_TO_WATCH:-40}
bat=
for b in /sys/class/power_supply/*; do
	[ "$(cat "$b/type" 2> /dev/null)" = Battery ] && [ -r "$b/capacity" ] && { bat=$b; break; }
done
# Hylki and what it started (WebKit's processes)
family() {
	for p in $(pgrep -x hylki -u "$(id -u)"); do
		echo "$p"
		pgrep -P "$p" || true
	done | sort -un
}

if [ "${1:-}" = night ]; then
	[ -n "$bat" ] || { echo "no battery here"; exit 1; }
	f=${XDG_STATE_HOME:-$HOME/.local/state}/hylki-night
	now=$(date +%s) cap=$(cat "$bat/capacity")
	[ -n "$(family)" ] && run="Hylki running" || run="Hylki not running"
	if [ -f "$f" ]; then
		read -r t0 c0 r0 < "$f"
		echo "since $(date -d "@$t0" '+%a %H:%M') ($r0 then): $((c0 - cap)) % of the battery in $(((now - t0) / 60)) min"
		echo "suspended in this boot: $(cat /sys/power/suspend_stats/success 2> /dev/null || echo '?') times"
	fi
	mkdir -p "$(dirname "$f")"
	echo "$now $cap $run" > "$f"
	echo "now: $cap %, $run, $(cat "$bat/status")"
	exit
fi

pids=$(family)
[ -n "$pids" ] || { echo "Hylki is not running: open it, close its window, and call this again"; exit 1; }
echo "hylki $(dpkg-query -W -f '${Version}' hylki 2> /dev/null), $(uname -m)"
ticks() { awk '{ sub(/^.*\) /, ""); print $12 + $13 }' "/proc/$1/stat"; }
# all threads of the process
switches() { cat /proc/"$1"/task/*/status 2> /dev/null | awk '/ctxt_switches/ { n += $2 } END { print n + 0 }'; }
t=$(mktemp -d)
trap 'rm -rf "$t"' EXIT
for p in $pids; do echo "$p $(ticks "$p") $(switches "$p")"; done > "$t/before"
sum=0 n=0 i=0
while [ $i -lt "$watch" ]; do
	if [ -n "$bat" ] && [ -r "$bat/current_now" ]; then
		c=$(cat "$bat/current_now")
		sum=$((sum + ${c#-} / 1000)) n=$((n + 1))
	fi
	sleep 2
	i=$((i + 2))
done
while read -r p c s; do
	[ -r "/proc/$p/stat" ] || { echo "$p has ended"; continue; }
	awk -v n="$(cat "/proc/$p/comm")" -v cpu=$(($(ticks "$p") - c)) -v sw=$(($(switches "$p") - s)) -v w="$watch" \
		'/^Pss:/ { p = $2 } /^Pss_Anon:/ { a = $2 } END { printf "%-16s %4d MB (%d MB not from files), %d ms of processor and %d wake-ups in %d s\n", n, p / 1024, a / 1024, cpu * 10, sw, w }' "/proc/$p/smaps_rollup"
done < "$t/before"
[ $n = 0 ] || echo "battery: $(cat "$bat/capacity") %, $(cat "$bat/status"), $((sum / n)) mA on average (the screen counts too)"
