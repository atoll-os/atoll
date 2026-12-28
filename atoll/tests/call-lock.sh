#!/bin/sh
# call-lock.sh [SHELL]: a call's window shows over GNOME Shell Mobile's lock screen, and nothing else
# is reachable there: the screen stays locked, no other window of the phone app, no other app that takes the phone app's
# id, no overview, no notification's action, and the lock screen is back when the call ends. call-lock.js says which
# cases; lock-window-client.js is the stand-in for GNOME Calls (a real Wayland client that counts what reaches its windows)
# and for an app that poses as it. SHELL must be GNOME Shell Mobile; one without the lock screen's call window is skipped (77).
set -eu
here=$(cd "$(dirname "$0")" && pwd)
pkg=$here/..
shell=${1:-gnome-shell}
FAILS=0
echo "$("$shell" --version 2>/dev/null || echo "no $shell"), a call over the lock screen:"
. "$here/headless-shell.sh"
export CHASSIS=handset SHELL_MONITOR=360x780
shell_setup
mkdir -p "$t/share/applications"
printf '[Desktop Entry]\nType=Application\nName=Calls\nExec=false\n' > "$t/share/applications/org.gnome.Calls.desktop"
cp "$here/lock-window.js" "$here/lock-window-client.js" "$t/"
SHELL_TIMEOUT=${SHELL_TIMEOUT:-240}
# L is mended in +atoll26. WIDE_LOCK_SCREEN=1 checks it on an older package too (with G_RESOURCE_OVERLAYS, say)
[ -n "${WIDE_LOCK_SCREEN:-}" ] || ! shell_before 51.2.mobile.8-0+atoll26 || WIDE_LOCK_SCREEN=0
shell_run "$here/call-lock.js" "export WIDE_LOCK_SCREEN=${WIDE_LOCK_SCREEN:-1}"
grep -q ': TEST SKIP' "$t/shell.log" && { echo "  skipped: not GNOME Shell Mobile"; exit 77; }
shell_report
[ $FAILS -eq 0 ] && echo "all ok" || { grep 'lock-window-client' "$t/shell.log" | head -10 || true; echo "$FAILS failed"; }
exit $FAILS
