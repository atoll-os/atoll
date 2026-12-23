#!/bin/sh
# test.sh [DIR]: installs the package from DIR (build.sh's OUTDIR) with only what it depends on and starts Weather on
# Xvfb with one place, Oslo. It must show a window, log no JavaScript error and have loaded Priel, which it does for the
# page of a place. The weather itself is not checked, the test passes without a network too. Runs as root INSIDE a fresh
# debian:sid container.
set -eu
dir=$(cd "${1:-out}" && pwd)
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq --no-install-recommends "$dir"/priel/libpriel-0-0_*.deb "$dir"/priel/gir1.2-priel-0_*.deb \
	"$dir"/gnome-weather_*_all.deb
dpkg -l gnome-weather gir1.2-priel-0 | grep -c '^ii' | grep -qx 2
# only now, so that they cannot stand in for a missing dependency of the package
apt-get install -y -qq --no-install-recommends xvfb xauth dbus-daemon xdotool

cat > /tmp/place.js <<'S'
imports.gi.versions.GWeather = '4.0';
const {Gio, GLib, GWeather} = imports.gi;
const city = GWeather.Location.get_world().find_nearest_city(59.91, 10.75);
const settings = new Gio.Settings({schema_id: 'org.gnome.Weather'});
settings.set_value('locations', new GLib.Variant('av', [city.serialize()]));
Gio.Settings.sync();
S
cat > /tmp/start.sh <<'S'
gjs /tmp/place.js
gnome-weather > /tmp/weather.log 2>&1 &
pid=$!
i=0
until xdotool search --onlyvisible --pid "$pid" > /dev/null 2>&1; do
	i=$((i + 1))
	[ "$i" -lt 60 ] && kill -0 "$pid" 2> /dev/null || { echo "no window"; cat /tmp/weather.log; exit 1; }
	sleep 0.5
done
sleep 2
kill -0 "$pid" || { echo "Weather ended"; cat /tmp/weather.log; exit 1; }
grep -q libpriel-0 "/proc/$pid/maps" || { echo "Priel is not loaded"; cat /tmp/weather.log; exit 1; }
kill "$pid"
S
GDK_BACKEND=x11 GSK_RENDERER=cairo GTK_A11Y=none GSETTINGS_BACKEND=keyfile \
	xvfb-run -a dbus-run-session -- sh /tmp/start.sh
cat /tmp/weather.log
if grep -qE 'JS ERROR|CRITICAL|Error:' /tmp/weather.log; then echo "test.sh: errors in the log" >&2; exit 1; fi
echo "test.sh: Weather $(dpkg-query -W -f '${Version}' gnome-weather) started, with Priel"
