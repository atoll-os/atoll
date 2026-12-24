#!/bin/sh
# keyboard-popover.sh [SHELL]: a popover with a text field stays open while the on-screen keyboard comes and goes, wherever
# in the window it is, and what is typed arrives. With mutter patch 0010 as it was at first, it closed as the keys came
# up (without animations as they went, and only at the bottom). keyboard-popover.js says what is checked. SHELL must be
# GNOME Shell Mobile, the only one that fits a window above the keyboard and has the patch; the test is skipped (77)
# with another.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
pkg=$here/..
shell=${1:-gnome-shell}
FAILS=0
case $(readlink -f "$(command -v "$shell")") in
*/gnome-mobile/*) ;;
*) echo "$shell is not GNOME Shell Mobile: skipped"; exit 77 ;;
esac
echo "$("$shell" --version), a popover with a text field and the on-screen keyboard:"
. "$here/headless-shell.sh"
export CHASSIS=handset SHELL_MONITOR=360x780
shell_setup
cp "$here/keyboard-popover-client.js" "$t/"
shell_run "$here/keyboard-popover.js"
shell_report
[ $FAILS -eq 0 ] && echo "all ok" || echo "$FAILS failed"
exit $FAILS
