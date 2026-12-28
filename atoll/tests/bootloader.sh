#!/bin/sh
# bootloader.sh [SHELL]: shell@atoll's "Restart to Bootloader…" and "Restart to Android…" in GNOME Shell Mobile's power
# menu (shell-atoll/restartto.js, bootloader.js, android.js). bootloader.js's script, inside the shell, activates each
# item, answers the confirmation dialog and checks what logind was asked: a stand-in for logind (bootloader-login1.js) on
# the test's own system bus writes its calls to a file, so nothing reboots, here or on a phone.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
pkg=$here/..
shell=${1:-gnome-shell}
FAILS=0
echo "$("$shell" --version 2>/dev/null || echo "no $shell"), Restart to Bootloader and to Android:"
. "$here/headless-shell.sh"
shell_setup
cp "$here/bootloader-login1.js" "$t/"
shell_run "$here/bootloader.js" "$(cat <<EOF
gjs -m "$t/bootloader-login1.js" > "$t/login1.log" 2>&1 &
i=0
until grep -q ready "$t/login1.log"; do
	i=\$((i + 1))
	[ \$i -lt 300 ] || { echo "bootloader: no logind stand-in" >&2; exit 1; }
	sleep 0.1
done
EOF
)"
shell_report
[ $FAILS -eq 0 ] && echo "all ok" || echo "$FAILS failed"
exit $FAILS
