#!/bin/sh
# screensaver-proxy-session.sh: org.freedesktop.ScreenSaver in the sessions atoll and vibeos with Debian's own
# gnome-session, gsd-screensaver-proxy and systemd, in a container this builds and removes (podman and the network;
# by hand, not in CI). The shell is a stand-in that takes the names the real one has; its unit is ordered as the real one.
# An app's hold must reach gnome-session in the atoll session, where the shell and gsd-power read it, and VibeOS's session
# must keep its own answer. Not here: a screen that stays on.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../.." && pwd)
t=$(mktemp -d)
c=atoll-ssp-$$
trap 'podman rm -f -t 1 "$c" > /dev/null 2>&1 || true; podman rmi "localhost/$c" > /dev/null 2>&1 || true; rm -rf "${t:?}"' EXIT
mkdir "$t/lab"
cp "$root/session/systemd-user/org.gnome.SettingsDaemon.ScreensaverProxy.service.d/50-vibeos.conf" \
	"$here/../session/screensaver-proxy.conf" "$here/../session/atoll.session" "$t/lab/"
grep -v '^Wants=' "$here/../session/atoll.session.conf" > "$t/lab/atoll.conf"
sed 's/atoll/vibeos/g' "$t/lab/atoll.conf" > "$t/lab/vibeos.conf"
sed 's/atoll/vibeos/g' "$t/lab/atoll.session" > "$t/lab/vibeos.session"

cat > "$t/lab/shell.py" <<'P'
import os, socket, sys
from gi.repository import Gio, GLib
def ready(*_):
    s = socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM)
    s.sendto(b'READY=1', os.environ['NOTIFY_SOCKET'].replace('@', '\0', 1))
Gio.bus_own_name(Gio.BusType.SESSION, 'org.gnome.Shell', 0, None, ready, None)
if sys.argv[1] == 'vibeos':
    Gio.bus_own_name(Gio.BusType.SESSION, 'org.freedesktop.ScreenSaver', 0, None, None, None)
GLib.MainLoop().run()
P
cat > "$t/lab/shell.service" <<'P'
[Unit]
After=gnome-session-manager.target
Requisite=gnome-session-initialized.target
PartOf=gnome-session-initialized.target
Before=gnome-session-initialized.target
[Service]
Type=notify
NotifyAccess=all
ExecStart=/usr/bin/python3 -I /lab/shell.py %i
P
cat > "$t/lab/app.py" <<'P'
# holds the screen as a player does, and says what gnome-session has of it
from gi.repository import Gio, GLib
bus = Gio.bus_get_sync(Gio.BusType.SESSION)
SM, SS = 'org.gnome.SessionManager', 'org.freedesktop.ScreenSaver'
def call(name, path, iface, method, args=None):
    return bus.call_sync(name, path, iface, method, args, None, 0, 3000, None).unpack()
def holds():
    ways = call(SM, '/org/gnome/SessionManager', SM, 'GetInhibitors')[0]
    return ' '.join(f"{call(SM, p, SM + '.Inhibitor', 'GetAppId')[0]}:{call(SM, p, SM + '.Inhibitor', 'GetFlags')[0]}" for p in ways) or 'none'
try:
    cookie, = call(SS, '/org/freedesktop/ScreenSaver', SS, 'Inhibit', GLib.Variant('(ss)', ('player', 'a film')))
    held = holds()
    call(SS, '/org/freedesktop/ScreenSaver', SS, 'UnInhibit', GLib.Variant('(u)', (cookie,)))
    print(f'{held}, then {holds()}')
except GLib.Error:
    print('no answer')
P
cat > "$t/lab/session.sh" <<'P'
# session.sh SESSION: runs it for the user u; "who answers | what gnome-session holds"
R=/run/user/$(id -u u)
as() {
	setpriv --reuid=u --regid=u --init-groups env HOME=/home/u XDG_RUNTIME_DIR="$R" DBUS_SESSION_BUS_ADDRESS="unix:path=$R/bus" \
		XDG_CURRENT_DESKTOP=GNOME XDG_SESSION_TYPE=wayland XDG_SESSION_CLASS=user "$@"
}
as systemctl --user daemon-reload
as gnome-session --session="$1" > /dev/null 2>&1 &
i=0; while [ "$(as systemctl --user is-active graphical-session.target)" != active ] && [ $i -lt 60 ]; do sleep 0.25; i=$((i + 1)); done
sleep 1
p=$(as busctl --user call org.freedesktop.DBus / org.freedesktop.DBus GetConnectionUnixProcessID s org.freedesktop.ScreenSaver 2> /dev/null | cut -d' ' -f2)
echo "${p:+$(tr '\0' ' ' < "/proc/$p/cmdline")}| $(as python3 -I /lab/app.py)"
as systemctl --user start gnome-session-shutdown.target > /dev/null 2>&1
i=0; while [ "$(as systemctl --user is-active graphical-session.target)" = active ] && [ $i -lt 40 ]; do sleep 0.25; i=$((i + 1)); done
sleep 1
P
cat > "$t/Containerfile" <<'P'
FROM docker.io/library/debian:sid
RUN apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends systemd systemd-sysv \
	libpam-systemd dbus dbus-user-session gnome-session gnome-settings-daemon python3 python3-gi dconf-gsettings-backend \
	> /tmp/apt.log 2>&1 || { tail -n 20 /tmp/apt.log; exit 1; }; rm -f /usr/sbin/policy-rc.d; useradd -m u; \
	systemctl set-default multi-user.target
COPY lab /lab
RUN cd /lab && chmod -R a+rX . && U=/usr/lib/systemd/user && P=$U/org.gnome.SettingsDaemon.ScreensaverProxy.service.d && \
	E=/usr/share/gnome-shell/extensions/shell@vibeos && mkdir -p $P $E && touch $E/idleinhibit.js && \
	install -m 644 50-vibeos.conf $P/50-vibeos.conf && install -m 644 shell.service $U/org.gnome.Shell@.service && \
	for s in atoll vibeos; do install -D -m 644 $s.conf $U/gnome-session@$s.target.d/$s.conf; \
	install -m 644 $s.session /usr/share/gnome-session/sessions/; done
CMD ["/sbin/init"]
P
podman build -q -t "localhost/$c" "$t" > /dev/null
podman run -d --name "$c" --systemd=always "localhost/$c" > /dev/null
i=0; until podman exec "$c" loginctl enable-linger u 2> /dev/null || [ $i -ge 40 ]; do sleep 0.25; i=$((i + 1)); done
sleep 1

FAILS=0
# is WHAT SESSION WANT
is() {
	o=$(podman exec "$c" sh /lab/session.sh "$2")
	if [ "$o" = "$3" ]; then echo "  ok: $1: $o"; else echo "  FAIL: $1: $o, not $3"; FAILS=$((FAILS + 1)); fi
}
proxy='/usr/libexec/gsd-screensaver-proxy | player:8, then none'
own='/usr/bin/python3 -I /lab/shell.py vibeos | no answer'
echo "org.freedesktop.ScreenSaver, with VibeOS's extension installed"
is "the atoll session without Atoll's file: the fault" atoll '| no answer'
podman exec "$c" sh -c 'install -m 644 /lab/screensaver-proxy.conf /usr/lib/systemd/user/org.gnome.SettingsDaemon.ScreensaverProxy.service.d/60-atoll.conf'
is "the atoll session: GNOME's proxy, gnome-session has the hold" atoll "$proxy"
is "VibeOS's session: its shell (here a name without the methods)" vibeos "$own"
is "the atoll session again after it" atoll "$proxy"
podman exec "$c" rm /usr/lib/systemd/user/org.gnome.SettingsDaemon.ScreensaverProxy.service.d/50-vibeos.conf \
	/usr/share/gnome-shell/extensions/shell@vibeos/idleinhibit.js
is "VibeOS's packages removed" atoll "$proxy"
[ $FAILS = 0 ] || { echo "$FAILS failed"; exit 1; }
echo "all passed"
