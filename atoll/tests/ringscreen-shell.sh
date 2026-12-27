#!/bin/sh
# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: The Atoll authors
#
# ringscreen-shell.sh SHELL: shell-atoll/ringscreen.js in a running GNOME Shell Mobile on the lock screen: a call that a
# stand-in for ModemManager has ringing in, and an alarm's sound through the real PipeWire and WirePlumber with
# atoll-phone's sound policy (ringscreen-shell.js says which cases). A stand-in for gsd-power turns the panel off after
# 15 s. Not checked: gsd-power itself, GNOME Calls and GNOME Clocks, a phone.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
pkg=$here/..
shell=${1:-gnome-shell}
FAILS=0
echo "$("$shell" --version), the screen while it rings:"
. "$here/headless-shell.sh"
. "$here/headless-sound.sh"
export CHASSIS=handset SHELL_MONITOR=360x780 SHELL_TIMEOUT=180
shell_setup
sound_setup with
shell_run "$here/ringscreen-shell.js" "$sound_start"
shell_report
[ $FAILS -eq 0 ] && echo "all ok" || echo "$FAILS failed"
exit $FAILS
