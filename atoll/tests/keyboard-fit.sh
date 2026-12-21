#!/bin/sh
# keyboard-fit.sh [SHELL [VIBEOS_EXTENSION]]: a maximized app's window over the on-screen keyboard keeps its tiled look
# and gets back exactly the state it had (keyboard-fit.js says which cases). SHELL must be GNOME Shell Mobile, the only
# one that fits a window above the keyboard; the test is skipped (77) with another. The shell runs as on the 6T: a
# handset (a hostnamed stand-in) at the panel's logical size, 360x780.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
pkg=$here/..
shell=${1:-gnome-shell}
vibeos=$(cd "${2:-$pkg/../extension}" && pwd)
FAILS=0
case $(readlink -f "$(command -v "$shell")") in
*/gnome-mobile/*) ;;
*) echo "$shell is not GNOME Shell Mobile: skipped"; exit 77 ;;
esac
echo "$("$shell" --version), a window over the on-screen keyboard:"
. "$here/headless-shell.sh"
export CHASSIS=handset SHELL_MONITOR=360x780
shell_setup
cp "$here/gestures-client.js" "$t/"
shell_run "$here/keyboard-fit.js"
shell_report
[ $FAILS -eq 0 ] && echo "all ok" || echo "$FAILS failed"
exit $FAILS
