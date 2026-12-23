#!/bin/sh
# shell-watchdog-shell.sh [SHELL]: GNOME Shell Mobile tells systemd that its main loop runs, sets the limit itself (shorter in
# a call, long around a suspend), and an endless loop in its JavaScript gets it killed; without GNOME_SHELL_WATCHDOG_SEC it
# says nothing. A stand-in plays systemd (shell-watchdog-systemd.py, needs python3): a container has none. SHELL must be
# GNOME Shell Mobile; another one is skipped (77).
set -eu
here=$(cd "$(dirname "$0")" && pwd)
pkg=$here/..
shell=${1:-gnome-shell}
FAILS=0
echo "$("$shell" --version 2>/dev/null || echo "no $shell"), the watchdog:"
command -v python3 > /dev/null || { echo "no python3"; exit 1; }
. "$here/headless-shell.sh"
export CHASSIS=handset SHELL_MONITOR=360x780
shell_setup
cp "$here/shell-watchdog-systemd.py" "$t/"
SHELL_TIMEOUT=${SHELL_TIMEOUT:-90}
listen="python3 '$t/shell-watchdog-systemd.py' '$t/run/notify' '$t/notify.log' &
until [ -S '$t/run/notify' ]; do sleep 0.1; done
export NOTIFY_SOCKET='$t/run/notify'"

shell_run "$here/shell-watchdog-shell.js" "$listen"
grep -q ': TEST SKIP' "$t/shell.log" && { echo "  skipped: not GNOME Shell Mobile"; exit 77; }
shell_report

rm -f "$t/run/notify" "$t/notify.log"
touch "$t/watched"
shell_run "$here/shell-watchdog-shell.js" "$listen
export GNOME_SHELL_WATCHDOG_SEC=12 GNOME_SHELL_WATCHDOG_CALL_SEC=10"
shell_report
if grep -q '^KILLED limit 10$' "$t/notify.log" && ! grep -q 'TEST NOT KILLED' "$t/shell.log"; then
	echo "  PASS an endless loop: ended"
else
	echo "  FAIL an endless loop: not ended"
	FAILS=$((FAILS + 1))
fi
[ $FAILS -eq 0 ] && echo "all ok" || echo "$FAILS failed"
exit $FAILS
