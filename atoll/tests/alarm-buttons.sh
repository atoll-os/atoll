#!/bin/sh
# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: The Atoll authors
#
# alarm-buttons.sh [SHELL]: "Stop" and "Snooze" of a ringing alarm or timer, in the notification of GNOME Clocks, work on
# GNOME Shell Mobile's lock screen without the PIN and leave it locked; every other button of every other app still asks
# for it (call-lock.sh has that for Calls). alarm-buttons.js says which cases. SHELL must be GNOME Shell Mobile; one
# without the rule is skipped (77), unless ALARM_BUTTONS_ANYWAY is set. SHELL_OVERLAYS is handed on as
# G_RESOURCE_OVERLAYS: with it a changed file of the shell can be tried without a build.
# Not checked: GNOME Clocks itself, its sound, a phone.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
pkg=$here/..
shell=${1:-gnome-shell}
FAILS=0
echo "$("$shell" --version 2>/dev/null || echo "no $shell"), a ringing alarm's buttons on the lock screen:"
. "$here/headless-shell.sh"
export CHASSIS=handset SHELL_MONITOR=360x780
shell_setup
cp "$here/lock-window.js" "$here/alarm-buttons-client.js" "$t/"
mkdir "$t/share/applications"
for id in org.gnome.clocks org.atollos.Test.Other; do
	printf '[Desktop Entry]\nType=Application\nName=Clocks\nExec=true\nDBusActivatable=true\n' > "$t/share/applications/$id.desktop"
done
SHELL_TIMEOUT=${SHELL_TIMEOUT:-120}
shell_run "$here/alarm-buttons.js" "${SHELL_OVERLAYS:+export G_RESOURCE_OVERLAYS='$SHELL_OVERLAYS'}
	${ALARM_BUTTONS_ANYWAY:+export ALARM_BUTTONS_ANYWAY=1}"
grep -q ': TEST SKIP' "$t/shell.log" && { echo "  skipped: this shell has no such buttons"; exit 77; }
shell_report
[ -z "${SHELL_LOG:-}" ] || cp "$t/shell.log" "$SHELL_LOG"
[ $FAILS -eq 0 ] && echo "all ok" || echo "$FAILS failed"
exit $FAILS
