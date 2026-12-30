#!/bin/sh
# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: The Atoll authors
#
# reminders.sh [SERVER [CASE...]]: the reminders of calendar events across a suspend, a restart and a change of the time
# zone. SERVER is GNOME Shell's calendar server, atoll-mobile-shell's by default (Debian's fails). reminders.py has the
# cases: standby tomorrow restart alone app zone, all of them by default, side by side. Each runs the real
# evolution-data-server with an invented calendar, on buses and in a home of its own; the suspend is a stand-in, the wall
# clock running ahead (reminders-clock.c). Changes /etc/localtime: only in a container (ATOLL_TEST_THROWAWAY=1).
# DEBIAN_SERVER is Debian's calendar server, for the case alone (gnome-shell's by default).
# Not checked: a real suspend, the shell that shows the notification (reminders-lock.sh), a phone.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
server=${1:-/opt/gnome-mobile/libexec/gnome-shell-calendar-server}
[ $# = 0 ] || shift
[ "${ATOLL_TEST_THROWAWAY:-}" = 1 ] || { echo "reminders.sh changes /etc/localtime: ATOLL_TEST_THROWAWAY=1 in a container" >&2; exit 2; }
[ -x "$server" ] || { echo "no $server" >&2; exit 2; }
debian=${DEBIAN_SERVER:-/usr/libexec/gnome-shell-calendar-server}
t=$(mktemp -d)
trap 'rm -rf "$t"' EXIT
cc -shared -fPIC -O1 -Wall -o "$t/clock.so" "$here/reminders-clock.c"

run() {	# CASE
	d=$t/$1
	mkdir -p "$d/home" "$d/config" "$d/data" "$d/cache" "$d/state"
	mkdir -m 700 "$d/run"
	cp "$t/clock.so" "$d/"
	env -i PATH=/usr/bin:/bin HOME="$d/home" XDG_RUNTIME_DIR="$d/run" XDG_CONFIG_HOME="$d/config" XDG_DATA_HOME="$d/data" \
		XDG_CACHE_HOME="$d/cache" XDG_STATE_HOME="$d/state" XDG_CURRENT_DESKTOP=GNOME GSETTINGS_BACKEND=keyfile \
		GIO_USE_VFS=local LC_ALL=de_DE.UTF-8 PYTHONDONTWRITEBYTECODE=1 ATOLL_TEST_DIR="$d" DEBIAN_SERVER="$debian" \
		dbus-run-session -- sh -c 'DBUS_SYSTEM_BUS_ADDRESS=$DBUS_SESSION_BUS_ADDRESS; export DBUS_SYSTEM_BUS_ADDRESS
			exec dbus-run-session -- timeout -k 5 120 python3 "$@"' sh "$here/reminders.py" "$server" "$1" > "$d/log" 2>&1
}

# the buses and evolution-data-server talk too
show() { grep -vE '^$|^dbus-daemon|^goa-daemon|libedbus-private' "$1" || true; }

FAILS=0
echo "reminders ($server)"
ln -sfn /usr/share/zoneinfo/Europe/Berlin /etc/localtime
cases=${*:-standby tomorrow restart alone app zone}
case " $cases " in *" alone "*) [ -x "$debian" ] || { echo "no $debian (DEBIAN_SERVER)" >&2; exit 2; } ;; esac
pids=
for c in $cases; do
	# the time zone is the container's: that case waits for the others
	[ "$c" = zone ] && continue
	run "$c" & pids="$pids $!:$c"
done
for p in $pids; do
	wait "${p%%:*}" || FAILS=$((FAILS + 1))
	echo " ${p#*:}"; show "$t/${p#*:}/log"
	[ -z "${REMINDERS_LOG:-}" ] || cat "$t/${p#*:}/server.log"
done
case " $cases " in *" zone "*)
	run zone || FAILS=$((FAILS + 1))
	echo " zone"; show "$t/zone/log"
	[ -z "${REMINDERS_LOG:-}" ] || cat "$t/zone/server.log" ;;
esac
if [ $FAILS = 0 ]; then echo "all ok"; else echo "$FAILS failed"; exit 1; fi
