#!/bin/sh
# viewers-phone.sh SOURCE: does the installed loupe, papers, gnome-text-editor, gnome-calculator, gnome-sound-recorder or
# gnome-authenticator fit a phone, in German, and are its actions at the bottom? A headless sway with a screen of 360x780
# opens it, with a file where it has one, at normal and at 150 % text.
# For gnome-sound-recorder: does "Undo" bring back all that was deleted? It has empty files, nothing is recorded.
# Its menu is only looked at where Priel is installed.
# gnome-authenticator needs gnome-keyring too; its keyring here is empty.
# For gnome-calculator the phone is on its side, 780x310 without the shell's bars: are all keys on the screen?
#   EXPECT=broken  passes if something is wrong: run it so against Debian's package first, or a pass says nothing.
# Needs sway, dbus-daemon, at-spi2-core, python3-gi, gir1.2-atspi-2.0, locales, adwaita-icon-theme and
# fonts-adwaita-sans; as root, it makes the German locale itself. SHOTS=DIR keeps pictures there (needs grim).
set -eu
ulimit -c 0

here=$(cd "$(dirname "$0")" && pwd)
src=${1:?usage: viewers-phone.sh loupe|papers|gnome-text-editor|gnome-calculator|gnome-sound-recorder|gnome-authenticator}
if [ "${2:-}" != inside ]; then
	locale -a | grep -qi '^de_DE.utf-\?8$' || localedef -i de_DE -f UTF-8 de_DE.UTF-8 || true
	mode=720x1560
	[ "$src" != gnome-calculator ] || mode=1560x620
	t=$(mktemp -d)
	trap 'rm -rf "$t"' EXIT
	rc=0
	for x in 1.0 1.5; do
		s=$t/$x
		mkdir -p "$s/home/.config/glib-2.0/settings" "$s/home/.config/gtk-4.0"
		mkdir -m 700 "$s/run"
		printf '[org/gnome/desktop/interface]\ntext-scaling-factor=%s\n' $x > "$s/home/.config/glib-2.0/settings/keyfile"
		# font, window buttons and text size come from the portal where there is one, and else from here, as GNOME
		# has them (96 dpi, times 1024)
		printf '[Settings]\ngtk-font-name=Adwaita Sans 11\ngtk-decoration-layout=appmenu:close\ngtk-xft-dpi=%s\n' "$(awk "BEGIN { print 98304 * $x }")" > "$s/home/.config/gtk-4.0/settings.ini"
		printf 'output * mode %s scale 2\ndefault_border none\nexec sh %s %s inside > %s 2>&1; exec true\n' \
			"$mode" "$here/viewers-phone.sh" "$src" "$s/out" > "$s/config"
		# glycin cannot build its sandbox in a container; the only picture here is the test's own
		env -i PATH=/usr/bin:/bin HOME="$s/home" XDG_RUNTIME_DIR="$s/run" LANG=de_DE.UTF-8 LANGUAGE=de X="$x" \
			SHOTS="${SHOTS:-}" GSETTINGS_BACKEND=keyfile GTK_A11Y=atspi GLYCIN_DISABLE_SANDBOX=i-know-the-risks \
			GSK_RENDERER=cairo LIBGL_ALWAYS_SOFTWARE=1 XDG_CURRENT_DESKTOP=GNOME XDG_SESSION_TYPE=wayland \
			WLR_BACKENDS=headless WLR_LIBINPUT_NO_DEVICES=1 WLR_RENDERER=pixman \
			timeout -k 5 100 dbus-run-session -- sway -c "$s/config" > "$s/log" 2>&1 || true
		sed "s/^/  text $x: /" "$s/out"
		grep -q '^done$' "$s/out" || { echo "  FAIL: the test did not get to its end"; tail -n 20 "$s/log"; exit 2; }
		! grep -q '^FAIL' "$s/out" || rc=1
	done
	# if the text did not grow, the round at 150 % says nothing
	small=$(sed -n 's/^label height //p' "$t/1.0/out") large=$(sed -n 's/^label height //p' "$t/1.5/out")
	[ "$large" -gt "$small" ] || { echo "  FAIL: the text is no larger at 1.5 ($small, $large px)"; exit 2; }
	case ${EXPECT:-fit} in
	fit) exit $rc ;;
	broken) [ $rc = 1 ] && echo "  ok: broken, as expected" || { echo "  FAIL: expected something to be wrong"; exit 1; } ;;
	*) echo "viewers-phone.sh: EXPECT is fit or broken" >&2; exit 2 ;;
	esac
	exit
fi

# from here on inside the session
ui() { python3 "$here/viewers-phone.py" "$@" 2>> "$HOME/ui.log"; }
until_() { for _ in $(seq 60); do "$@" && return; sleep 0.25; done; return 1; }
shown() { ui names | cut -f1 | grep -qxF "$1"; }
gone() { ! shown "$1"; }
fits() {
	sleep 0.7
	[ -z "${SHOTS:-}" ] || grim "$SHOTS/$src-$X-$(echo "$1" | tr ' ' -).png"
	[ -n "${height:-}" ] || height=$(ui height)
	e=$(ui edge)
	[ "${e%% *}" -gt 0 ] || { echo "FAIL: $1: nothing on the screen"; return; }
	[ "${e%% *}" -le 360 ] && echo "ok: $1 fits ($e)" || echo "FAIL: $1 reaches to $e"
}
# lower NAME: NAME is in the lowest 100 px of the screen, and wholly on it
lower() {
	y=$(ui names | awk -F'\t' -v n="$1" '$1 == n { split($2, b, " "); if (b[2] >= 680 && b[1] >= 0 && b[1] + b[3] <= 360) y = b[2] } END { print y }')
	[ -n "$y" ] && echo "ok: \"$1\" is at the bottom" || echo "FAIL: \"$1\" is not at the bottom"
}
# finger NAME...: each is large enough for a finger, 44 x 44 px
finger() {
	for n in "$@"; do
		b=$(ui names | awk -F'\t' -v n="$n" '$1 == n { split($2, b, " "); if (b[3] * b[4] > a) { a = b[3] * b[4]; w = b[3]; h = b[4] } } END { print w + 0, h + 0 }')
		[ "${b% *}" -ge 44 ] && [ "${b#* }" -ge 44 ] && echo "ok: \"$n\" is $b px" || echo "FAIL: \"$n\" is $b px, not 44"
	done
}
# keys: the ten digits are on the screen, 310 px high
keys() {
	sleep 0.7
	[ -z "${SHOTS:-}" ] || grim "$SHOTS/$src-$X-$1.png"
	[ -n "${height:-}" ] || height=$(ui height)
	ui names | awk -F'\t' -v m="$1" '$1 ~ /^[0-9]$/ { split($2, b, " "); n++; if (b[2] + b[4] > low) low = b[2] + b[4] }
		END { print (n >= 10 && low <= 310 ? "ok" : "FAIL") ": " m ": " n + 0 " digits, the lowest ends at " low + 0 " of 310" }'
}
cd "$HOME"
case $src in
loupe)
	python3 - <<-'EOF'
	import struct, zlib
	def chunk(k, d): return struct.pack('>I', len(d)) + k + d + struct.pack('>I', zlib.crc32(k + d))
	row = b'\0' + b'\x30\x80\xc0' * 400
	open('bild.png', 'wb').write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', 400, 300, 8, 2, 0, 0, 0))
	                             + chunk(b'IDAT', zlib.compress(row * 300)) + chunk(b'IEND', b''))
	EOF
	cp bild.png bild2.png
	loupe "$HOME/bild.png" > app.log 2>&1 & app=$!
	until_ shown 'Bild bearbeiten' || echo "FAIL: no picture"
	fits 'the picture'
	lower Teilen
	lower 'In den Papierkorb verschieben'
	finger Hauptmenü Schließen 'Bild bearbeiten' Bildeigenschaften Teilen 'In den Papierkorb verschieben' 'Vergrößerung umschalten'
	ui press 'Bild bearbeiten' && until_ shown Abbrechen || echo "FAIL: no crop page"
	fits 'the crop page'
	;;
papers)
	python3 - <<-'EOF'
	o = [b'<</Type/Catalog/Pages 2 0 R>>', b'<</Type/Pages/Kids[3 0 R 4 0 R]/Count 2>>'] + \
	    [b'<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]>>'] * 2
	out, at = b'%PDF-1.4\n', []
	for i, b in enumerate(o, 1):
	    at.append(len(out)); out += b'%d 0 obj' % i + b + b'endobj\n'
	x = len(out)
	out += b'xref\n0 5\n0000000000 65535 f \n' + b''.join(b'%010d 00000 n \n' % a for a in at)
	open('dokument.pdf', 'wb').write(out + b'trailer<</Size 5/Root 1 0 R>>\nstartxref\n%d\n%%%%EOF\n' % x)
	EOF
	papers "$HOME/dokument.pdf" > app.log 2>&1 & app=$!
	until_ shown Verkleinern || echo "FAIL: no document"
	fits 'the document'
	for n in Suche Verkleinern Vergrößern; do lower "$n"; done
	[ "$(ui names | cut -f1 | grep -cxF Verkleinern)" = 1 ] && echo "ok: zoom buttons only in the bar" || echo "FAIL: zoom buttons over the text too"
	finger Dokumentenmenü Schließen 'Seitenleiste ein-/ausblenden' 'Dokument bearbeiten'
	kill $app; until_ gone Dokumentenmenü
	papers > app.log 2>&1 & app=$!
	until_ shown Hauptmenü || echo "FAIL: no start page"
	finger Hauptmenü Schließen
	;;
gnome-text-editor)
	printf 'Eine Zeile\n' > notiz.txt
	gnome-text-editor --standalone "$HOME/notiz.txt" > app.log 2>&1 & app=$!
	until_ shown Hauptmenü || echo "FAIL: no document"
	fits 'the document'
	ui press 'Zuletzt verwendete Dokumente' || echo "FAIL: no Open button"
	fits 'the Open popover'
	;;
gnome-sound-recorder)
	d=$HOME/.local/share/org.gnome.SoundRecorder
	mkdir -p "$d"
	for n in 1 2 3; do touch -d "2026-01-0$n" "$d/Aufnahme $n"; done
	rows() { [ "$(ui rows recording.delete)" = "$1" ]; }
	files() { ls "$d" | wc -l; }
	gnome-sound-recorder > app.log 2>&1 & app=$!
	until_ rows 3 || echo "FAIL: no list of recordings"
	fits 'the list'
	lower Aufnehmen
	ui row recording.delete && until_ rows 2 && ui row recording.delete && until_ rows 1 || echo "FAIL: cannot delete"
	fits 'the message'
	ui press Rückgängig
	until_ rows 3 && echo "ok: one Undo brings back both" || echo "FAIL: Undo brings back $(($(ui rows recording.delete) - 1)) of 2"
	sleep 12
	[ "$(files)" = 3 ] && echo "ok: and their files stay" || echo "FAIL: $(files) of 3 files left after Undo"
	ui row recording.delete && until_ rows 2 && ui press Schließen
	sleep 2
	[ "$(files)" = 2 ] && echo "ok: closing the window deletes what waits" || echo "FAIL: $(files) files after closing, not 2"
	# the menu is a sheet at the bottom, with a button to close it
	if python3 -c 'import gi; gi.require_version("Priel", "0")' 2> /dev/null; then
		gnome-sound-recorder > app.log 2>&1 & app=$!
		until_ shown Hauptmenü && ui press Hauptmenü
		sheet() { ui names | awk -F'\t' '$1 == "Schließen" { split($2, b, " "); if (b[2] >= 390) y = b[2] } END { exit !y }'; }
		until_ sheet && echo "ok: the menu is a sheet" || echo "FAIL: the menu is no sheet"
		fits 'the menu'
	else
		echo "skipped: no Priel here, the menu is a popover"
	fi
	;;
gnome-authenticator)
	printf test | gnome-keyring-daemon --daemonize --unlock --components=secrets > /dev/null 2>&1
	authenticator > app.log 2>&1 & app=$!
	until_ shown 'Neues Konto' || echo "FAIL: no list of accounts"
	fits 'the list'
	ui press 'Neues Konto'
	until_ shown 'QR-Code scannen' || echo "FAIL: no form for an account"
	fits 'a new account'
	shown Hinzufügen && echo "ok: \"Hinzufügen\" is there" || echo "FAIL: no \"Hinzufügen\""
	;;
gnome-calculator)
	for m in basic advanced financial programming conversion; do
		gnome-calculator --mode=$m > app.log 2>&1 & app=$!
		until_ shown Hauptmenü || echo "FAIL: no window"
		keys $m
		[ $m = conversion ] || { kill $app; until_ gone Hauptmenü; }
	done
	;;
esac
echo "label height $height"
echo done
kill $app 2> /dev/null || true
swaymsg exit > /dev/null 2>&1
