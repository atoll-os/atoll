#!/bin/sh
# viewers-touch.sh: does a tap on the trash button of the installed Loupe leave the picture alone while the button cannot
# be seen? Loupe fades its controls out, and a widget that is faded out still takes a tap. A headless GNOME Shell with a
# screen of 360x780 puts a finger on the button's place: in a window, in fullscreen, while the controls fade, and for as
# long as they need to come back. The first tap may only show the controls. The second has to move the picture to the
# trash, or the finger was beside the button and the first says nothing.
#   EXPECT=deletes  passes if the first tap deletes the picture in every case.
# Needs gnome-shell, dbus-daemon, python3, adwaita-icon-theme and fonts-adwaita-sans.
set -eu
ulimit -c 0

here=$(cd "$(dirname "$0")" && pwd)
t=$(mktemp -d)
trap 'rm -rf "$t"' EXIT
mkdir -m 700 "$t/run"
mkdir -p "$t/home/.config/gtk-4.0"
: > "$t/out"
printf '[Settings]\ngtk-font-name=Adwaita Sans 11\ngtk-decoration-layout=appmenu:close\n' > "$t/home/.config/gtk-4.0/settings.ini"
python3 - "$t/home" <<'EOF'
import os, struct, sys, zlib
def chunk(k, d): return struct.pack('>I', len(d)) + k + d + struct.pack('>I', zlib.crc32(k + d))
png = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', 400, 700, 8, 2, 0, 0, 0)) \
    + chunk(b'IDAT', zlib.compress((b'\0' + b'\x30\x80\xc0' * 400) * 700)) + chunk(b'IEND', b'')
for case in ('window', 'fullscreen', 'fading', 'held'):
    os.mkdir(f'{sys.argv[1]}/{case}')
    for n in (1, 2):
        open(f'{sys.argv[1]}/{case}/{n}.png', 'wb').write(png)
EOF

# glycin cannot build its sandbox in a container; the only pictures here are the test's own
env -i PATH=/usr/bin:/bin HOME="$t/home" XDG_RUNTIME_DIR="$t/run" LANG=C.UTF-8 GSETTINGS_BACKEND=memory \
	NO_AT_BRIDGE=1 GTK_A11Y=none GIO_USE_VFS=local GSK_RENDERER=cairo GDK_DEBUG=no-portals \
	GLYCIN_DISABLE_SANDBOX=i-know-the-risks TOUCH_OUT="$t/out" \
	dbus-run-session -- sh -c 'DBUS_SYSTEM_BUS_ADDRESS=$DBUS_SESSION_BUS_ADDRESS exec timeout -k 5 110 "$@"' sh \
	gnome-shell --headless --wayland --no-x11 --virtual-monitor 360x780 \
	--automation-script "$here/viewers-touch-shell.js" > "$t/log" 2>&1 || true

case ${EXPECT:-safe} in
safe) want='there gone' ;;
deletes) want='gone gone' ;;
*) echo "viewers-touch.sh: EXPECT is safe or deletes" >&2; exit 2 ;;
esac
rc=0
for c in window fullscreen fading held; do
	got=$(sed -n "s/^$c //p" "$t/out")
	[ "$got" = "$want" ] && echo "  ok: $c: after one tap and after two the picture is: $got" ||
		{ echo "  FAIL: $c: after one tap and after two the picture is: ${got:-not looked at}, not $want"; rc=1; }
done
[ -s "$t/out" ] || tail -n 30 "$t/log"
exit $rc
