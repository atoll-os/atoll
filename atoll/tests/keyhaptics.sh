#!/bin/sh
# keyhaptics.sh [SHELL]: the on-screen keyboard's keys and the steps of the text cursor tick (keyhaptics.js says what is
# checked). feedbackd is a stand-in on the test's own bus, nothing vibrates.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
pkg=$here/..
shell=${1:-gnome-shell}
FAILS=0
echo "$("$shell" --version), the keyboard's ticks:"
. "$here/headless-shell.sh"
shell_setup
shell_run "$here/keyhaptics.js"
shell_report
[ $FAILS -eq 0 ] && echo "all ok" || echo "$FAILS failed"
exit $FAILS
