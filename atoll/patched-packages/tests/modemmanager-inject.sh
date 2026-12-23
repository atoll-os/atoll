#!/bin/sh
# modemmanager-inject.sh TREE PATCH: does the patched ModemManager take a modem's word that a part of the assistance
# data arrived, whether it comes after the modem's answer to the request, before it, or not at all? TREE is the patched
# source (dpkg-source -x of the package build.sh made), PATCH the change under test. The same scenarios run without
# PATCH first: "indication-first" must fail there, or the test does not see the fault.
# Needs gcc with its address sanitizer, pkg-config, libqmi-glib-dev and patch. Takes a few seconds.
set -eu

here=$(cd "$(dirname "$0")" && pwd)
tree=${1:?usage: modemmanager-inject.sh TREE PATCH} patch=${2:?usage: modemmanager-inject.sh TREE PATCH}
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
mkdir -p "$t/old/src"
cp "$tree/src/mm-shared-qmi.c" "$t/old/src/"
patch -s -R -d "$t/old" -p1 < "$patch" || { echo "  FAIL: $patch is not in $tree"; exit 1; }
build before "$t/old/src/mm-shared-qmi.c" &
b=$!
build after "$tree/src/mm-shared-qmi.c"
wait $b

scenarios="answer-first indication-first answer-after-next-part no-indication late-indication both-late refuses fails
	fails-then-answers fails-then-refuses"
# run BUILD MODEM SCENARIO: its output and exit status into files; the runs mostly wait, so all go at once
run() { if "$t/$1/run" "$2" "$3" > "$t/$1-$2-$3" 2>&1; then echo 0; else echo 1; fi > "$t/$1-$2-$3.rc"; }
for m in orbits xtra; do
	run before $m answer-first &
	run before $m indication-first &
	for s in $scenarios; do run after $m "$s" & done
done
wait
rc() { return "$(cat "$t/$1.rc")"; }
said() { head -c 600 "$t/$1"; }

for m in orbits xtra; do
	echo "a modem that takes the data as $m"
	if rc before-$m-answer-first; then ok "without the patch, the answer first: taken"
	else bad "without the patch, the answer first: $(said before-$m-answer-first)"; fi
	if rc before-$m-indication-first; then bad "without the patch, the indication first: taken, so the test is blind"
	elif grep -q '^Failed to receive indication' "$t/before-$m-indication-first"; then
		ok "without the patch, the indication first: it waits in vain"
	else bad "without the patch, the indication first, another failure: $(said before-$m-indication-first)"; fi
	for s in $scenarios; do
		if rc "after-$m-$s"; then ok "$s: $(said "after-$m-$s")"; else bad "$s: $(said "after-$m-$s")"; fi
	done
done
[ $FAILS = 0 ] && echo "PASS" || { echo "FAILED: $FAILS"; exit 1; }
