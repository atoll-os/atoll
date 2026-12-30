#!/bin/sh
# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: The Atoll authors
#
# startup-sleep.sh [SHELL]: a phone that goes to sleep, or idle, while its session starts, before shell@atoll locks it,
# still gets its lock screen. The stage stayed hidden, and 120 s later the session ended. SHELL must be GNOME Shell Mobile;
# one that does not hold its startup is skipped (77). startup-sleep.js tells the shell of the sleep as the extension is
# loaded, and startup-sleep-check.js looks at the stage.
# Not checked: a real suspend, a phone.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
pkg=$here/..
shell=${1:-gnome-shell}
echo "$("$shell" --version 2>/dev/null || echo "no $shell"), a sleep while the session starts:"
. "$here/headless-shell.sh"
export CHASSIS=handset SHELL_MONITOR=360x780
SHELL_TIMEOUT=${SHELL_TIMEOUT:-60}

one() {
	FAILS=0
	shell_setup
	extension=$t/share/gnome-shell/extensions/shell@atoll
	cp "$here/startup-sleep.js" "$extension/"
	sed -i "0,/^import /s//import '.\/startup-sleep.js';\n&/" "$extension/extension.js"
	shell_run "$here/startup-sleep-check.js" "export STARTUP_CASE=$1"
	grep -q ': TEST SKIP' "$t/shell.log" && { echo "  skipped: this shell does not hold its startup"; exit 77; }
	shell_report
	exit $FAILS
}
out=$(mktemp -d)
trap 'rm -rf "${out:?}"' EXIT
cases="awake asleep-and-back asleep asleep-without-delay idle never-locked"
for case in $cases; do
	(one "$case") > "$out/$case" 2>&1 &
	echo $! > "$out/$case.pid"
done
failed=0
for case in $cases; do
	code=0
	wait "$(cat "$out/$case.pid")" || code=$?
	grep '^  \(PASS\|FAIL\)' "$out/$case" || cat "$out/$case"
	[ $code -ne 77 ] || exit 77
	[ $code -eq 0 ] || failed=$((failed + 1))
done
[ $failed -eq 0 ] && echo "all ok" || echo "$failed failed"
exit $failed
