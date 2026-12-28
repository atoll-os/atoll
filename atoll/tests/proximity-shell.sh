#!/bin/sh
# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: The Atoll authors
#
# proximity-shell.sh SHELL: shell-atoll/proximity.js in a running GNOME Shell Mobile, with a call's window over the lock
# screen: while the phone is near, ringing or in a call, no touch reaches that window, which is an app's and not the
# shell's (proximity-shell.js says which cases). lock-window-client.js stands in for GNOME Calls, the script itself for
# ModemManager, iio-sensor-proxy and gsd-power's WakeUpScreen. Not checked: gsd-power itself, a real sensor, a phone.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
pkg=$here/..
shell=${1:-gnome-shell}
FAILS=0
echo "$("$shell" --version), the screen of a phone that is near something:"
. "$here/headless-shell.sh"
export CHASSIS=handset SHELL_MONITOR=360x780 SHELL_TIMEOUT=${SHELL_TIMEOUT:-180}
shell_setup
mkdir -p "$t/share/applications"
printf '[Desktop Entry]\nType=Application\nName=Calls\nExec=false\n' > "$t/share/applications/org.gnome.Calls.desktop"
cp "$here/lock-window.js" "$here/lock-window-client.js" "$t/"
shell_run "$here/proximity-shell.js"
grep -q ': TEST SKIP' "$t/shell.log" && { echo "  skipped: not GNOME Shell Mobile"; exit 77; }
shell_report
[ $FAILS -eq 0 ] && echo "all ok" || echo "$FAILS failed"
exit $FAILS
