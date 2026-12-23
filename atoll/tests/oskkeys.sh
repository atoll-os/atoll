#!/bin/sh
# oskkeys.sh [SHELL]: auto-correction and the full stop for two spaces on the keys of the on-screen keyboard, in a real
# text field (oskkeys.js says what is checked; which words are corrected is wordsuggestions-test.js's).
set -eu
here=$(cd "$(dirname "$0")" && pwd)
pkg=$here/..
shell=${1:-gnome-shell}
FAILS=0
echo "$("$shell" --version), the keys' text:"
. "$here/headless-shell.sh"
export CHASSIS=handset SHELL_MONITOR=360x780
shell_setup
cp "$here/oskkeys-client.js" "$t/"
shell_run "$here/oskkeys.js"
shell_report
[ $FAILS -eq 0 ] && echo "all ok" || echo "$FAILS failed"
exit $FAILS
