#!/bin/sh
# popup-no-keyboard.sh [SHELL]: a menu opens by touch on a seat that has no keyboard, or has none any more, and the
# shell lives.
# Without mutter patch 0011 meta_wayland_keyboard_can_popup () goes over a table that is not there. What comes of that is
# chance: the session is down, or, where GLib checks its arguments as Debian's does, only its criticals are in the log.
# So the test looks for those too.
# popup-no-keyboard.js says what is checked; each case has a shell of its own, as the first crash would hide the second.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
pkg=$here/..
shell=${1:-gnome-shell}
FAILS=0
echo "$("$shell" --version 2>/dev/null || echo "no $shell"), a popup without a keyboard on the seat:"
. "$here/headless-shell.sh"
export SHELL_MONITOR=360x780
shell_setup
cp "$here/popup-no-keyboard-client.js" "$t/"
for mode in never gone; do
	echo " $mode"
	shell_run "$here/popup-no-keyboard.js" "export POPUP_MODE=$mode"
	shell_report
	if grep 'CRITICAL.*g_hash_table_iter' "$t/shell.log"; then
		echo "  FAIL: a table that is not there was used"
		FAILS=$((FAILS + 1))
	fi
done
[ $FAILS -eq 0 ] && echo "all ok" || echo "$FAILS failed"
exit $FAILS
