#!/bin/sh
# try-warning.sh: tools/try-warning.sh with Debian's cellbroadcastd and a stand-in for the shell's notifications. Each
# made-up warning is shown, also the second on the same channel; a test alert is not; the real service is stopped before
# and started after. Everything is on buses and in directories of its own.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
t=$(mktemp -d)
trap 'rm -rf "$t"' EXIT
FAILS=0
is() { if [ "$1" = "$2" ]; then echo "  ok: $3"; else echo "  FAIL: $3: $1 (not: $2)"; FAILS=$((FAILS + 1)); fi; }
mkdir "$t/bin" "$t/schemas" "$t/home"
printf '#!/bin/sh\necho "$2" >> "%s/service"\n' "$t" > "$t/bin/systemctl"
chmod +x "$t/bin/systemctl"
cp /usr/share/glib-2.0/schemas/org.freedesktop.cbd.* "$here/../phone/96_atoll-cell-broadcast.gschema.override" "$t/schemas/"
glib-compile-schemas --strict "$t/schemas"
cat > "$t/shell.py" << 'EOF'
import sys, dbus, dbus.service, dbus.mainloop.glib
from gi.repository import GLib
dbus.mainloop.glib.DBusGMainLoop(set_as_default=True)
bus = dbus.SessionBus()
class Notifications(dbus.service.Object):
    @dbus.service.method('org.gtk.Notifications', in_signature='ssa{sv}')
    def AddNotification(self, app, ident, n):
        print(n['title'], '|', n['body'], file=open(sys.argv[1], 'a'))
name = dbus.service.BusName('org.gtk.Notifications', bus)
Notifications(bus, '/org/gtk/Notifications')
GLib.MainLoop().run()
EOF
: > "$t/shown"
env PATH="$t/bin:$PATH" HOME="$t/home" XDG_DATA_HOME="$t/home/data" GSETTINGS_BACKEND=memory GSETTINGS_SCHEMA_DIR="$t/schemas" \
	dbus-run-session -- sh -eu -c '
	python3 "$1/shell.py" "$1/shown" & shell=$!
	sleep 1
	for w in "4371 It'\''s \"one\"" "4371 It'\''s \"one\"" "4380 a test"; do
		sh "$2" "${w%% *}" 0 "${w#* }" > /dev/null
	done
	kill $shell' - "$t" "$here/../tools/try-warning.sh"
is "$(cat "$t/shown")" "Extreme Danger Alert | It's \"one\"
Extreme Danger Alert | It's \"one\"" "a warning each time, and no test alert"
is "$(tr '\n' ' ' < "$t/service")" "stop start stop start stop start " "the real service stopped and started"
[ $FAILS -eq 0 ] && echo "all ok"
exit $FAILS
