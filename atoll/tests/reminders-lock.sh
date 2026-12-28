#!/bin/sh
# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: The Atoll authors
#
# reminders-lock.sh [SHELL]: the reminder of a calendar event in GNOME Shell Mobile: on the lock screen without details
# unless the settings say so, heard through shell@atoll's reminderfeedback, snoozed and dismissed. reminders-lock.js says
# which cases. The calendar server is the one beside SHELL (CALENDAR_SERVER: another one), with the real
# evolution-data-server and an invented calendar; one that asks nobody to wake the phone is skipped (77). Stand-ins:
# feedbackd and vibeos.Wakeup. Not checked: a suspend (reminders.sh), feedbackd's sound and vibration, a phone.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
pkg=$here/..
shell=${1:-/opt/gnome-mobile/bin/gnome-shell}
server=${CALENDAR_SERVER:-${shell%/bin/*}/libexec/gnome-shell-calendar-server}
grep -qs vibeos.Wakeup "$server" || { echo "skipped: $server does not have the phone woken"; exit 77; }
FAILS=0
echo "$("$shell" --version), a calendar event's reminder on the lock screen:"
. "$here/headless-shell.sh"
export CHASSIS=handset SHELL_MONITOR=360x780
shell_setup
cp "$here/lock-window.js" "$here/reminders-lock-client.js" "$t/"
# the shell shows the notifications of apps it knows
mkdir "$t/share/applications"
printf '[Desktop Entry]\nType=Application\nName=Reminder Notifications\nExec=true\nNoDisplay=true\n' \
	> "$t/share/applications/org.gnome.Shell.CalendarServer.desktop"
SHELL_TIMEOUT=${SHELL_TIMEOUT:-120}
shell_run "$here/reminders-lock.js" "
gjs -m $t/reminders-lock-client.js > $t/client.log 2>&1 &
for i in \$(seq 100); do gdbus call --session --dest org.atollos.Test.Calendar --object-path /test \
	--method org.atollos.Test.Calendar.Heard > /dev/null 2>&1 && break; sleep 0.1; done
(until gdbus call --session --dest org.gtk.Notifications --object-path / --method org.freedesktop.DBus.Peer.Ping; do sleep 0.2; done
	exec $server --replace) > $t/server.log 2>&1 &"
shell_report
[ -z "${SHELL_LOG:-}" ] || cp "$t/shell.log" "$SHELL_LOG"
[ $FAILS -eq 0 ] && echo "all ok" || { cat "$t/client.log" "$t/server.log"; echo "$FAILS failed"; }
exit $FAILS
