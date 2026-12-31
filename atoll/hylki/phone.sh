#!/bin/sh
# phone.sh: can a message be sent with the installed Hylki on a phone, in German? A headless sway opens a mailto: link with
# it, upright (360x780), at normal text size: "Senden" has to be wholly on the screen, and nothing may reach past its edge.
# Then it opens a message file, in a window of its own: nothing may reach past the edge there either.
# The account is invented, and its server is a port of this machine where nobody listens. Nothing is sent.
#   EXPECT=broken  passes if "Senden" is not on the screen and the message file is cut: run it so against upstream's
#                  package first, or a pass says nothing.
# An app that does not start proves nothing: that ends with 2, whatever is expected.
# Needs sway, dbus-daemon, at-spi2-core, python3-gi, gir1.2-atspi-2.0, locales, gnome-keyring, adwaita-icon-theme and
# fonts-adwaita-sans; as root, it makes the German locale itself. SHOTS=DIR keeps a picture there (needs grim).
set -eu
ulimit -c 0

here=$(cd "$(dirname "$0")" && pwd)
W=360 H=780
if [ "${1:-}" != inside ]; then
	locale -a | grep -qi '^de_DE.utf-\?8$' || localedef -i de_DE -f UTF-8 de_DE.UTF-8 || true
	t=$(mktemp -d)
	trap 'rm -rf "$t"' EXIT
	mkdir -p "$t/home/.config/hylki" "$t/home/.config/gtk-4.0"
	mkdir -m 700 "$t/run"
	printf '[Settings]\ngtk-font-name=Adwaita Sans 11\ngtk-decoration-layout=appmenu:close\n' > "$t/home/.config/gtk-4.0/settings.ini"
	cat > "$t/home/.config/hylki/accounts.toml" <<-'EOF'
	[[accounts]]
	name = "Privat"
	email = "mara@example.org"
	imap_host = "127.0.0.1"
	imap_port = 9
	smtp_host = "127.0.0.1"
	smtp_port = 9
	username = "mara@example.org"
	password = "erfunden"
	EOF
	chmod 600 "$t/home/.config/hylki/accounts.toml"
	printf 'output * mode %sx%s scale 2\ndefault_border none\nexec sh %s inside > %s 2>&1; exec true\n' \
		$((W * 2)) $((H * 2)) "$here/phone.sh" "$t/out" > "$t/config"
	# neither glycin nor WebKit can build its sandbox in a container; the only content here is the test's own
	env -i PATH=/usr/bin:/bin HOME="$t/home" XDG_RUNTIME_DIR="$t/run" LANG=de_DE.UTF-8 LANGUAGE=de SHOTS="${SHOTS:-}" \
		GSETTINGS_BACKEND=memory GTK_A11Y=atspi GLYCIN_DISABLE_SANDBOX=i-know-the-risks \
		WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS=1 GSK_RENDERER=cairo LIBGL_ALWAYS_SOFTWARE=1 \
		XDG_CURRENT_DESKTOP=GNOME XDG_SESSION_TYPE=wayland \
		WLR_BACKENDS=headless WLR_LIBINPUT_NO_DEVICES=1 WLR_RENDERER=pixman \
		timeout -k 5 200 dbus-run-session -- sway -c "$t/config" > "$t/log" 2>&1 || true
	touch "$t/out"
	sed 's/^/  /' "$t/out"
	grep -q '^done$' "$t/out" || { echo "  ERROR: it did not get to its end"; tail -n 20 "$t/log"; tail -n 20 "$t/home/app.log" 2> /dev/null || true; exit 2; }
	rc=0
	! grep -q '^FAIL' "$t/out" || rc=1
	case ${EXPECT:-fit} in
	fit) exit $rc ;;
	broken)
		grep -q '^FAIL: "Senden"' "$t/out" || { echo "  FAIL: expected \"Senden\" not to be there"; exit 1; }
		grep -q '^FAIL: the message file' "$t/out" || { echo "  FAIL: expected the message file to be cut"; exit 1; }
		echo "  ok: broken, as expected" ;;
	*) echo "phone.sh: EXPECT is fit or broken" >&2; exit 2 ;;
	esac
	exit
fi

# from here on inside the session
ui() { python3 "$here/../patched-packages/tests/viewers-phone.py" "$@" 2>> "$HOME/ui.log"; }
app=
trap '[ -z "$app" ] || kill -9 "$app" 2> /dev/null || true; swaymsg exit > /dev/null 2>&1' EXIT
cd "$HOME"
printf erfunden | gnome-keyring-daemon --unlock --components=secrets > /dev/null 2>&1 || true
hylki 'mailto:clara@example.org?subject=Frage' > app.log 2>&1 & app=$!
# the window is there: the list, or the composer over it. "Schließen" is the window's own button on both
LIMIT=90 ui look > look || { echo "ERROR: the window does not come to rest"; exit 1; }
# the composer slides in after the window is laid out as a phone's
sleep 3
ui look > look || { echo "ERROR: the window does not come to rest"; exit 1; }
[ -z "${SHOTS:-}" ] || grim "$SHOTS/hylki-phone.png"
tail -n +3 look > names
[ -s names ] || { echo "ERROR: nothing on the screen"; exit 1; }
s=$(awk -F'\t' -v w=$W '$1 == "Senden" { split($2, b, " "); print b[1], b[1] + b[3], (b[1] >= 0 && b[1] + b[3] <= w ? "in" : "out"); exit }' names)
case $s in
*in) echo "ok: \"Senden\" is on the screen (${s% in} of $W)" ;;
'') echo 'FAIL: "Senden" is not on the screen: no composer' ;;
*) echo "FAIL: \"Senden\" is past the edge (${s% out} of $W)" ;;
esac
e=$(sed -n 1p look)
[ "${e%% *}" -le $W ] && echo "ok: the furthest reaches to $e" || echo "FAIL: the furthest reaches to $e"

kill -9 "$app" 2> /dev/null; wait "$app" 2> /dev/null || true
printf '%s\n' 'From: Clara <clara@example.org>' 'To: mara@example.org' 'Subject: Winterangebote' \
	'Date: Thu, 31 Dec 2026 10:00:00 +0100' 'MIME-Version: 1.0' 'Content-Type: text/html; charset=utf-8' '' \
	'<p>Hallo</p><img src="http://example.org/a.png" width="300" height="80">' > m.eml
hylki m.eml >> app.log 2>&1 & app=$!
# the list opens too, and sway puts the two side by side: only the file's window counts, and it gets the whole screen
WINDOW=Winterangebote; export WINDOW
LIMIT=90 ui look > look || { echo "ERROR: the message file has no window"; exit 1; }
swaymsg "[title=\"$WINDOW\"] fullscreen enable" > /dev/null || { echo "ERROR: sway does not find the window of the message file"; exit 1; }
sleep 3
ui look > look || { echo "ERROR: the window of the message file does not come to rest"; exit 1; }
[ -z "${SHOTS:-}" ] || grim "$SHOTS/hylki-file.png"
tail -n +3 look > names
[ -s names ] || { echo "ERROR: nothing in the window of the message file"; exit 1; }
e=$(sed -n 1p look)
[ "${e%% *}" -le $W ] && echo "ok: the message file fits, the furthest reaches to $e" || echo "FAIL: the message file is cut, the furthest reaches to $e"
echo done
