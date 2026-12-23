#!/bin/sh
# shell-parts.sh [SHELL [VIBEOS_EXTENSION]]: the small parts of shell@atoll that work on GNOME Shell's own objects, in a
# headless GNOME Shell: shell-parts.js says what is checked. No motor turns: feedbackd is a stand-in, which hears what
# the real one would.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
pkg=$here/..
shell=${1:-gnome-shell}
vibeos=$(cd "${2:-$pkg/../extension}" && pwd)
FAILS=0
echo "$("$shell" --version), shell@atoll's small parts:"
. "$here/headless-shell.sh"
shell_setup
# a rate of its own, which framelog must report
SHELL_MONITOR=1080x2340@90
cp "$here/gestures-client.js" "$t/"
shell_run "$here/shell-parts.js"
shell_report
[ $FAILS -eq 0 ] && echo "all ok" || echo "$FAILS failed"
exit $FAILS
