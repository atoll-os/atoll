#!/bin/sh
# automation-init.sh: does every automation script for GNOME Shell run when the shell's start is over before the script is
# loaded? GNOME Shell imports it while it starts and connects to startup-complete only after that. If the import takes
# longer, nobody calls run(), and the test does nothing until its time limit. So each script that exports run() has to
# export init() too, and look at Main.layoutManager._startingUp there; or take both from automation() of lock-window.js.
# Where run() only waits because init() does all of the work, init() need not look there.
# Reads the files only. extension/ and apps/ are VibeOS's and not looked at.
#
# automation-init.sh [DIR]  DIR is searched for the scripts (atoll/ by default)
set -eu

here=$(cd "$(dirname "$0")" && pwd)
dir=${1:-$here/..}
t=$(mktemp)
trap 'rm -f "$t"' EXIT
FAILS=0 n=0
waits='export async function run() {
    await new Promise(() => {});
}'
grep -rlE --include='*.js' '^export ((async )?function run\(|(const )?\{[^}]*\brun\b)' "$dir" | sort > "$t" || true
while read -r f; do
	n=$((n + 1))
	grep -q '^export const {init, run} = automation(' "$f" && continue
	# nothing is lost if nobody calls a run() that is this one line, as long as there is an init()
	grep -q '^export function init() {' "$f" &&
		[ "$(sed -n '/^export async function run() {/,/^}/p' "$f")" = "$waits" ] && continue
	# the body of init(), up to the brace in the first column
	sed -n '/^export function init() {/,/^}/p' "$f" | grep -q 'layoutManager\._startingUp' && continue
	echo "  FAIL: ${f#"$dir"/}: run() without an init() that looks at _startingUp"
	FAILS=$((FAILS + 1))
done < "$t"
# none found: the search is wrong, not the tree right
[ $n -gt 0 ] || { echo "  FAIL: no automation script in $dir"; exit 1; }
[ $FAILS = 0 ] || exit 1
echo "  ok: $n automation scripts, each with init()"
