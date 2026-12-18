#!/bin/sh
# overview-probe.sh [SHELL [VIBEOS_EXTENSION]]: run overview-probe.js in a headless GNOME Shell Mobile of its own
# (headless-shell.sh) and keep its screenshots in PROBE_OUT (default: a new directory under /var/tmp). On the 6T the
# headless shell renders on the phone's GPU, so a window card the phone's session draws empty shows up in the
# screenshots too, per GTK renderer (PROBE_RENDERERS, default "gl vulkan"). On the phone:
#   GSETTINGS_SCHEMA_DIR=/opt/gnome-mobile/share/glib-2.0/schemas SHELL_MONITOR=360x780 \
#     sh atoll/tests/overview-probe.sh /opt/gnome-mobile/bin/gnome-shell /usr/share/gnome-shell/extensions/shell@vibeos
set -eu
here=$(cd "$(dirname "$0")" && pwd)
pkg=$here/..
shell=${1:-gnome-shell}
vibeos=$(cd "${2:-$pkg/../extension}" && pwd)
FAILS=0
. "$here/headless-shell.sh"
export CHASSIS=handset
shell_setup
cp "$here/gestures-client.js" "$t/"
out=${PROBE_OUT:-$(mktemp -d /var/tmp/overview-probe.XXXXXX)}
mkdir -p "$out"
# the shell runs under env -i: the output directory and the renderers go into the script itself
gen=$(mktemp -d)
sed "s#GLib.getenv('PROBE_OUT') ?? DIR#'$out'#; s#GLib.getenv('PROBE_RENDERERS') ?? 'gl vulkan'#'${PROBE_RENDERERS:-gl vulkan}'#" \
	"$here/overview-probe.js" > "$gen/overview-probe.js"
shell_run "$gen/overview-probe.js"
rm -rf "$gen"
shell_report
cp "$t/shell.log" "$out/"
echo "  screenshots in $out"
exit $FAILS
