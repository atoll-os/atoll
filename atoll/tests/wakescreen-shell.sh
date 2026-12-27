#!/bin/sh
# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: The Atoll authors
#
# wakescreen-shell.sh SHELL: shell-atoll/wakescreen.js in a running GNOME Shell Mobile: real notifications on the lock
# screen while the panel is off by the power key (wakescreen-shell.js says which cases). Nobody answers WakeUpScreen
# here, as gsd-power does not when the shell turned the panel off. Not checked: gsd-power itself, a real call, a phone.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
pkg=$here/..
shell=${1:-gnome-shell}
FAILS=0
echo "$("$shell" --version), a notification on the dark lock screen:"
. "$here/headless-shell.sh"
export CHASSIS=handset SHELL_MONITOR=360x780
shell_setup
shell_run "$here/wakescreen-shell.js"
shell_report
[ $FAILS -eq 0 ] && echo "all ok" || echo "$FAILS failed"
exit $FAILS
