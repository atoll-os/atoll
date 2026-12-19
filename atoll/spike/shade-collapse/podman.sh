#!/bin/sh
# podman.sh DEB [JS_DIR]: spike.sh in a debian:sid container with the built GNOME Shell Mobile (an
# atoll-mobile-shell deb). JS_DIR, if given, is a gnome-shell-mobile js/ tree (git archive of the commit to measure)
# overlaid on the binary's own resources.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../../.." && pwd)
deb=$(readlink -f "$1")
js=${2:+$(readlink -f "$2")}
podman run --rm --platform linux/amd64 -v "$repo:/src:ro,z" -v "$(dirname "$deb"):/deb:ro,z" ${js:+-v "$js:/js:ro,z"} debian:sid sh -c "
set -e
apt-get update -qq >/dev/null
apt-get install -y -qq --no-install-recommends /deb/$(basename "$deb") gnome-settings-daemon-common gjs \
	gir1.2-gtk-4.0 gir1.2-modemmanager-1.0 libglib2.0-bin gsettings-desktop-schemas dbus dbus-daemon procps \
	>/dev/null 2>&1
mkdir -p /run/systemd/seats
export GSETTINGS_SCHEMA_DIR=/opt/gnome-mobile/share/glib-2.0/schemas
${js:+export G_RESOURCE_OVERLAYS=/org/gnome/shell/ui=/js/ui:/org/gnome/shell/misc=/js/misc}
cp -r /src /w
sh /w/atoll/spike/shade-collapse/spike.sh /opt/gnome-mobile/bin/gnome-shell
"
