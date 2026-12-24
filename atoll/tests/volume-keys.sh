#!/bin/sh
# volume-keys.sh [SHELL]: the volume keys for the app in front that asks for them (shell-atoll/volumekeys.js), in a headless
# GNOME Shell in the atoll mode, with two apps and a virtual keyboard. volume-keys.js says which cases. Not here: an app
# in a Flatpak sandbox, and a phone's own keys.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
pkg=$here/..
shell=${1:-gnome-shell}
FAILS=0
echo "$("$shell" --version), the volume keys for an app:"
. "$here/headless-shell.sh"
CHASSIS=handset SHELL_MONITOR=360x780 SHELL_TIMEOUT=120
export CHASSIS SHELL_MONITOR SHELL_TIMEOUT
shell_setup
mkdir -p "$t/share/applications"
for app in Camera Other; do
	printf '[Desktop Entry]\nType=Application\nName=%s\nExec=true\n' "$app" > "$t/share/applications/test.atoll.$app.desktop"
done
cp "$here/volume-keys-client.js" "$t/"
shell_run "$here/volume-keys.js"
shell_report
[ $FAILS -eq 0 ] && echo "all ok" || echo "$FAILS failed"
exit $FAILS
