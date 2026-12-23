#!/bin/sh
# modemmanager-loc.sh TREE PATCHES: gives the patched ModemManager's requests to the modem's location service a stand-in
# modem. Does ModemManager take the modem's result whether it comes after the modem's answer to the request, before it,
# or not at all (0023: assistance data and which of it the modem takes, SUPL server, NMEA types, operation mode), and
# does it give the time first to a modem that needs it for assistance data (0024)? TREE is the patched source
# (dpkg-source -x of the package build.sh made), PATCHES the folder with the two patches. The same scenarios run
# without them first and must fail there, or the test does not see the fault.
# Needs gcc with its address sanitizer, pkg-config, libqmi-glib-dev and patch. Takes a few seconds.
set -eu

here=$(cd "$(dirname "$0")" && pwd)
tree=${1:?usage: modemmanager-loc.sh TREE PATCHES} patches=${2:?usage: modemmanager-loc.sh TREE PATCHES}
t=$(mktemp -d)
trap 'rm -rf "$t"' EXIT
FAILS=0
ok() { echo "  ok: $*"; }
bad() { echo "  FAIL: $*"; FAILS=$((FAILS + 1)); }

# build NAME SOURCE: the test program with the sections of SOURCE
build() {
	mkdir "$t/$1"
	awk '/^\/\*\*\*\*\*/ { on = 0; next }
		/^\/\* Location: internal helper: (LOC requests|setup minimum|select operation)/ { on = 1 }
		/^\/\* Location: (Set SUPL|Load SUPL|load supported|inject )/ { on = 1 }
		on' "$2" > "$t/$1/loc-sections.c"
	for f in mm_shared_qmi_location_inject_assistance_data mm_shared_qmi_location_load_supported_assistance_data \
		mm_shared_qmi_location_load_supl_server mm_shared_qmi_location_set_supl_server \
		setup_required_nmea_traces set_gps_operation_mode; do
		grep -q "^$f (" "$t/$1/loc-sections.c" || { echo "  FAIL: no $f in $2"; exit 1; }
	done
	gcc -g -O1 -Wall -fsanitize=address,undefined -fno-sanitize-recover=undefined -I "$t/$1" -o "$t/$1/run" \
		"$here/modemmanager-loc.c" $(pkg-config --cflags --libs qmi-glib)
}
# back NAME: takes the patch NAME-*.patch out of $t/old
back() {
	patch -s -R -d "$t/old" -p1 < "$(echo "$patches/$1"-*.patch)" || { echo "  FAIL: $1 is not in $tree"; exit 1; }
}
mkdir -p "$t/old/src"
cp "$tree/meson.build" "$t/old/"
cp "$tree/src/mm-shared-qmi.c" "$t/old/src/"
cp "$t/old/src/mm-shared-qmi.c" "$t/after.c"
back 0024
cp "$t/old/src/mm-shared-qmi.c" "$t/notime.c"
back 0023
cp "$t/old/src/mm-shared-qmi.c" "$t/before.c"
builds=
for b in after notime before; do build $b "$t/$b.c" & builds="$builds $!"; done
for b in $builds; do wait "$b" || exit 1; done

# nothing else may wait for an indication only once the answer is there
late=$(awk '/^[a-z_]+_ready \(QmiClientLoc/ { f = $1 } /^}/ { f = "" } f && /g_signal_connect/ { print f }' "$t/after.c")
[ "$late" = loc_register_events_ready ] && ok "no other request to the location service listens late" ||
	bad "these listen only after the answer: $late"

all="answer-first indication-first answer-after-next-part taken-then-refuses no-indication late-indication both-late
	refuses fails fails-then-answers fails-then-refuses"
times="needs-time time-refused time-refused-late time-fails time-unanswered time-indication-first"
inject="orbits xtra"
others="source get-server set-server nmea nmea-set mode mode-set"
# run BUILD WHAT SCENARIO: its output and exit status into files; the runs mostly wait, so many go at once
run() { if "$t/$1/run" "$2" "$3" > "$t/$1-$2-$3" 2>&1; then echo 0; else echo 1; fi > "$t/$1-$2-$3.rc"; }
for m in $inject $others; do
	run before $m answer-first &
	run before $m indication-first &
	for s in $all; do run after $m "$s" & done
	case " $inject " in *" $m "*)
		run notime $m needs-time &
		for s in $times; do run after $m "$s" & done ;;
	esac
	wait
done
rc() { return "$(cat "$t/$1.rc")"; }
said() { head -c 600 "$t/$1"; }

for m in $inject $others; do
	echo "$m"
	if rc before-$m-answer-first; then ok "without 0023, the answer first: taken"
	else bad "without 0023, the answer first: $(said before-$m-answer-first)"; fi
	if rc before-$m-indication-first; then bad "without 0023, the indication first: taken, so the test is blind"
	elif grep -Eq '^(Failed to receive|Operation timed out)' "$t/before-$m-indication-first"; then
		ok "without 0023, the indication first: it waits in vain"
	else bad "without 0023, the indication first, another failure: $(said before-$m-indication-first)"; fi
	scenarios=$all
	case " $inject " in *" $m "*)
		scenarios="$all $times"
		if rc notime-$m-needs-time; then bad "without 0024, a modem without the time: taken, so the test is blind"
		elif grep -q '^LOC service: ' "$t/notime-$m-needs-time"; then ok "without 0024, a modem without the time: rejected"
		else bad "without 0024, a modem without the time, another failure: $(said notime-$m-needs-time)"; fi ;;
	esac
	for s in $scenarios; do
		if rc "after-$m-$s"; then ok "$s: $(said "after-$m-$s")"; else bad "$s: $(said "after-$m-$s")"; fi
	done
done
[ $FAILS = 0 ] && echo "PASS" || { echo "FAILED: $FAILS"; exit 1; }
