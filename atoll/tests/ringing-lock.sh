#!/bin/sh
# ringing-lock.sh [SHELL]: the window GNOME Clocks has for a ringing alarm or timer shows over GNOME Shell Mobile's lock
# screen, and nothing else is reachable there: the screen stays locked, no other window of Clocks, no other app that takes
# the window's app id or Clocks' name on the bus, and the lock screen is back when the window closes. ringing-lock.js says which
# cases; lock-window-client.js is the stand-in for Clocks and for an app that poses as it. SHELL must be GNOME Shell
# Mobile; one without the rule for the ringing window is skipped (77).
set -eu
here=$(cd "$(dirname "$0")" && pwd)
pkg=$here/..
shell=${1:-gnome-shell}
FAILS=0
echo "$("$shell" --version 2>/dev/null || echo "no $shell"), a ringing alarm over the lock screen:"
. "$here/headless-shell.sh"
export CHASSIS=handset SHELL_MONITOR=360x780
shell_setup
cp "$here/lock-window.js" "$here/lock-window-client.js" "$t/"
SHELL_TIMEOUT=${SHELL_TIMEOUT:-240}
# K is mended in +atoll26. WIDE_LOCK_SCREEN=1 checks it on an older package too (with G_RESOURCE_OVERLAYS, say)
[ -n "${WIDE_LOCK_SCREEN:-}" ] || ! shell_before 51.2.mobile.8-0+atoll26 || WIDE_LOCK_SCREEN=0
shell_run "$here/ringing-lock.js" "export WIDE_LOCK_SCREEN=${WIDE_LOCK_SCREEN:-1}"
grep -q ': TEST SKIP' "$t/shell.log" && { echo "  skipped: this shell does not show the ringing window"; exit 77; }
shell_report
[ $FAILS -eq 0 ] && echo "all ok" || { grep 'lock-window-client' "$t/shell.log" | head -10 || true; echo "$FAILS failed"; }
exit $FAILS
