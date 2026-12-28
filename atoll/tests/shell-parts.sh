#!/bin/sh
# shell-parts.sh [SHELL]: the small parts of shell@atoll that work on GNOME Shell's own objects, in a
# headless GNOME Shell: shell-parts.js says what is checked. No motor turns: feedbackd is a stand-in, which hears what
# the real one would.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
pkg=$here/..
shell=${1:-gnome-shell}
FAILS=0
echo "$("$shell" --version), shell@atoll's small parts:"
. "$here/headless-shell.sh"
shell_setup
# the stand-in has feedbackd's name to itself: where feedbackd is installed, the keyhaptics part has the bus start it
mkdir -p "$t/share/dbus-1/services"
printf '[D-BUS Service]\nName=org.sigxcpu.Feedback\nExec=/bin/false\n' > "$t/share/dbus-1/services/org.sigxcpu.Feedback.service"
# a rate of its own, which framelog must report
SHELL_MONITOR=1080x2340@90
cp "$here/gestures-client.js" "$t/"
shell_run "$here/shell-parts.js"
shell_report
[ $FAILS -eq 0 ] && echo "all ok" || echo "$FAILS failed"
exit $FAILS
