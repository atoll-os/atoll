#!/bin/sh
# modemmanager-inject.sh TREE PATCHES: gives the patched ModemManager's injection code a stand-in modem. Does it take
# the modem's word that a part of the assistance data arrived, whether that comes after the modem's answer to the
# request, before it, or not at all (0023), and does it give the time first to a modem that needs it (0024)? TREE is
# the patched source (dpkg-source -x of the package build.sh made), PATCHES the folder with the two patches. The same
# scenarios run without them first and must fail there, or the test does not see the fault.
# Needs gcc with its address sanitizer, pkg-config, libqmi-glib-dev and patch. Takes a few seconds.
set -eu

here=$(cd "$(dirname "$0")" && pwd)
tree=${1:?usage: modemmanager-inject.sh TREE PATCHES} patches=${2:?usage: modemmanager-inject.sh TREE PATCHES}
t=$(mktemp -d)
trap 'rm -rf "$t"' EXIT
FAILS=0
ok() { echo "  ok: $*"; }
bad() { echo "  FAIL: $*"; FAILS=$((FAILS + 1)); }

# build NAME SOURCE: the test program with the section of SOURCE
build() {
	mkdir "$t/$1"
	awk '/^\/\* Location: inject assistance data \*\/$/ { on = 1; next } on && /^\/\*\*\*\*\*/ { exit } on' "$2" > "$t/$1/inject-section.c"
	grep -q '^mm_shared_qmi_location_inject_assistance_data (' "$t/$1/inject-section.c" ||
		{ echo "  FAIL: no injection code in $2"; exit 1; }
	gcc -g -O1 -Wall -fsanitize=address,undefined -fno-sanitize-recover=undefined -I "$t/$1" -o "$t/$1/run" \
		"$here/modemmanager-inject.c" $(pkg-config --cflags --libs qmi-glib)
}
# back NAME: takes the patch NAME-*.patch out of $t/old
back() {
	patch -s -R -d "$t/old" -p1 < "$(echo "$patches/$1"-*.patch)" || { echo "  FAIL: $1 is not in $tree"; exit 1; }
}
mkdir -p "$t/old/src"
cp "$tree/meson.build" "$t/old/"
cp "$tree/src/mm-shared-qmi.c" "$t/old/src/"
build after "$t/old/src/mm-shared-qmi.c"
back 0024
build notime "$t/old/src/mm-shared-qmi.c"
back 0023
build before "$t/old/src/mm-shared-qmi.c"

scenarios="answer-first indication-first answer-after-next-part no-indication late-indication both-late refuses fails
	fails-then-answers fails-then-refuses needs-time time-refused time-refused-late time-fails time-unanswered
	time-indication-first"
# run BUILD MODEM SCENARIO: its output and exit status into files; the runs mostly wait, so all go at once
run() { if "$t/$1/run" "$2" "$3" > "$t/$1-$2-$3" 2>&1; then echo 0; else echo 1; fi > "$t/$1-$2-$3.rc"; }
for m in orbits xtra; do
	run before $m answer-first &
	run before $m indication-first &
	run notime $m needs-time &
	for s in $scenarios; do run after $m "$s" & done
done
wait
rc() { return "$(cat "$t/$1.rc")"; }
said() { head -c 600 "$t/$1"; }

for m in orbits xtra; do
	echo "a modem that takes the data as $m"
	if rc before-$m-answer-first; then ok "without 0023, the answer first: taken"
	else bad "without 0023, the answer first: $(said before-$m-answer-first)"; fi
	if rc before-$m-indication-first; then bad "without 0023, the indication first: taken, so the test is blind"
	elif grep -q '^Failed to receive indication' "$t/before-$m-indication-first"; then
		ok "without 0023, the indication first: it waits in vain"
	else bad "without 0023, the indication first, another failure: $(said before-$m-indication-first)"; fi
	if rc notime-$m-needs-time; then bad "without 0024, a modem without the time: taken, so the test is blind"
	elif grep -q '^LOC service: ' "$t/notime-$m-needs-time"; then ok "without 0024, a modem without the time: rejected"
	else bad "without 0024, a modem without the time, another failure: $(said notime-$m-needs-time)"; fi
	for s in $scenarios; do
		if rc "after-$m-$s"; then ok "$s: $(said "after-$m-$s")"; else bad "$s: $(said "after-$m-$s")"; fi
	done
done
[ $FAILS = 0 ] && echo "PASS" || { echo "FAILED: $FAILS"; exit 1; }
