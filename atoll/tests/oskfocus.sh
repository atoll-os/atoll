#!/bin/sh
# oskfocus.sh [SHELL]: with shell@atoll, a tap on the focused field brings GNOME's on-screen keyboard
# back, also where the app never asks for it (a web page's password box), and a tap elsewhere in its window does not.
# oskfocus.js says what is checked.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
pkg=$here/..
shell=${1:-gnome-shell}
FAILS=0
echo "$("$shell" --version 2>/dev/null || echo "no $shell"), a tap on a focused field:"
. "$here/headless-shell.sh"
shell_setup
cp "$here/oskfocus-client.js" "$t/"
shell_run "$here/oskfocus.js"
shell_report
[ $FAILS -eq 0 ] && echo "all ok" || echo "$FAILS failed"
exit $FAILS
