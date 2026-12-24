#!/bin/sh
# test.sh [DIR]: installs the package from DIR (build.sh's OUTDIR) with only what it depends on and starts Maps on Xvfb.
# It must show a window, log no JavaScript error and have loaded Priel. No map is loaded, the test passes without a
# network too. Runs as root INSIDE a fresh debian:sid container.
set -eu
dir=$(cd "${1:-out}" && pwd)
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq --no-install-recommends "$dir"/priel/libpriel-0-0_*.deb "$dir"/priel/gir1.2-priel-0_*.deb \
	"$dir"/gnome-maps_*_"$(dpkg --print-architecture)".deb
dpkg -l gnome-maps gir1.2-priel-0 | grep -c '^ii' | grep -qx 2
# only now, so that they cannot stand in for a missing dependency of the package
apt-get install -y -qq --no-install-recommends xvfb xauth dbus-daemon xdotool

cat > /tmp/start.sh <<'S'
gnome-maps > /tmp/maps.log 2>&1 &
pid=$!
i=0
until xdotool search --onlyvisible --pid "$pid" > /dev/null 2>&1; do
	i=$((i + 1))
	[ "$i" -lt 60 ] && kill -0 "$pid" 2> /dev/null || { echo "no window"; cat /tmp/maps.log; exit 1; }
	sleep 0.5
done
sleep 2
kill -0 "$pid" || { echo "Maps ended"; cat /tmp/maps.log; exit 1; }
grep -q Priel-0.typelib "/proc/$pid/maps" || { echo "Priel is not loaded"; cat /tmp/maps.log; exit 1; }
# Maps loads the library with the first menu that needs it
gjs -c 'imports.gi.versions.Priel = "0"; if (!imports.gi.Priel.MenuSheet.$gtype) throw 1' > /dev/null 2>&1 ||
	{ echo "no PrielMenuSheet"; exit 1; }
kill "$pid"
S
GDK_BACKEND=x11 GSK_RENDERER=cairo GTK_A11Y=none GSETTINGS_BACKEND=memory \
	xvfb-run -a dbus-run-session -- sh /tmp/start.sh
cat /tmp/maps.log
if grep -qE 'JS ERROR|CRITICAL|Error:' /tmp/maps.log; then echo "test.sh: errors in the log" >&2; exit 1; fi
echo "test.sh: Maps $(dpkg-query -W -f '${Version}' gnome-maps) started, with Priel"
