#!/bin/sh
# keypreview.sh [SHELL]: the letter pressed on GNOME's on-screen keyboard shows above the finger, and shift tapped twice
# stays (keypreview.js says what is checked). Needs GNOME Shell Mobile, whose keyboard lifts its keys.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
pkg=$here/..
shell=${1:-gnome-shell}
FAILS=0
echo "$("$shell" --version), the letter above the finger:"
. "$here/headless-shell.sh"
export CHASSIS=handset SHELL_MONITOR=360x780
shell_setup
shell_run "$here/keypreview.js"
shell_report
[ $FAILS -eq 0 ] && echo "all ok" || echo "$FAILS failed"
exit $FAILS
