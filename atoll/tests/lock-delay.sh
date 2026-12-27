#!/bin/sh
# lock-delay.sh [SHELL]: GNOME Shell Mobile's screen shield (ui/screenShield.js) waits for
# org.gnome.desktop.screensaver lock-delay when the system suspends, as it does when the session goes idle, and locks
# on waking when the delay is over. Before, a suspend (the power key) locked at once whatever the delay, and an idle
# lock that a suspend interrupted came only after the delay's awake time. lock-delay.js says what is checked.
# Since +atoll24 waking within the delay shows the lock screen until the first input; before, it went back to the session
# at once. ci.yml runs this on the newest release, which may be an older one, so the package's version says which it is
# (a build of +atoll24 before its release is "+atoll24~ci..."). Without the package the new behaviour is expected.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
pkg=$here/..
shell=${1:-gnome-shell}
FAILS=0
echo "$("$shell" --version 2>/dev/null || echo "no $shell"), the screen locks after lock-delay, suspended or not:"
. "$here/headless-shell.sh"
shell_setup
v=$(dpkg-query -W -f '${Version}' atoll-mobile-shell 2>/dev/null || true)
waits=1
[ -z "$v" ] || dpkg --compare-versions "$v" ge '51.2.mobile.8-0+atoll24~' || waits=0
echo "  atoll-mobile-shell ${v:-not installed}: woken within the delay, $([ $waits = 1 ] && echo 'the lock screen waits for input' || echo 'back in the session at once')"
shell_run "$here/lock-delay.js" "export WAITS_FOR_INPUT=$waits"
shell_report
[ $FAILS -eq 0 ] && echo "all ok" || echo "$FAILS failed"
exit $FAILS
