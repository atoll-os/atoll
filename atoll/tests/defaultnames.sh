#!/bin/sh
# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: The Atoll authors
#
# defaultnames.sh [SHELL]: the app chosen for a role has the role's name in the shell (shell-atoll/defaultnames.js), in a
# headless GNOME Shell in German. The choice is GLib's own: made-up desktop entries, one of them where Flatpak puts them
# and one the person's own, the types' cache by update-desktop-database, and mimeapps.list written by gio, as Settings
# does. defaultnames.js says which cases. Not checked: a phone.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
pkg=$here/..
shell=${1:-gnome-shell}
FAILS=0
for x in gio update-desktop-database msgfmt; do command -v $x > /dev/null || { echo "defaultnames.sh: needs $x" >&2; exit 2; }; done
echo "$("$shell" --version), the chosen apps' names:"
. "$here/headless-shell.sh"
export CHASSIS=handset SHELL_MONITOR=${SHELL_MONITOR:-360x780}
shell_setup
ext=$t/share/gnome-shell/extensions/shell@atoll
mkdir -p "$ext/locale/de/LC_MESSAGES"
msgfmt -o "$ext/locale/de/LC_MESSAGES/atoll.mo" "$pkg/po/de.po"
flatpak=$t/data/flatpak/exports/share
mkdir -p "$t/share/applications" "$t/data/applications" "$flatpak/applications"
app() { # DIR ID NAME TYPES [LINE]
	printf '[Desktop Entry]\nType=Application\nName=%s\nExec=true\nMimeType=%s\n%s\n' "$3" "$4" "${5:-}" > "$1/$2.desktop"
}
a=$t/share/applications
app "$a" eu.jumplink.curlew Curlew 'x-scheme-handler/sms;'
app "$flatpak/applications" sm.puri.Chatty Chatty 'x-scheme-handler/sms;'
app "$a" org.example.Player Player 'video/x-ogm+ogg;audio/x-vorbis+ogg;'
app "$a" org.example.Tunes Tunes 'audio/x-vorbis+ogg;'
app "$a" org.gnome.Epiphany Web 'x-scheme-handler/http;application/pdf;' 'Name[de]=Netz'
app "$a" org.example.Fox Fox 'x-scheme-handler/http;'
app "$a" org.example.Post Post 'x-scheme-handler/mailto;'
app "$t/data/applications" org.example.Post 'Brief' 'x-scheme-handler/mailto;'
cat > "$t/config/mimeapps.list" << 'EOL'
[Default Applications]
x-scheme-handler/sms=eu.jumplink.curlew.desktop
x-scheme-handler/http=org.gnome.Epiphany.desktop
application/pdf=org.gnome.Epiphany.desktop
x-scheme-handler/mailto=org.example.Post.desktop
video/x-ogm+ogg=org.example.Player.desktop
audio/x-vorbis+ogg=org.example.Player.desktop
EOL
for d in "$a" "$t/data/applications" "$flatpak/applications"; do update-desktop-database "$d"; done
before=$(cd "$t" && find share/applications data -type f -name '*.desktop' -exec cksum {} + | sort)
# gettext translates nothing in the C locale, and German's is not on every machine: C.UTF-8 under its name
mkdir "$t/locale"
cp -r /usr/lib/locale/C.utf8 "$t/locale/de_DE.UTF-8"
shell_env="LOCPATH=$t/locale LANG=de_DE.UTF-8 LANGUAGE=de XDG_DATA_DIRS=$t/share:$flatpak:/usr/local/share:/usr/share"
shell_run "$here/defaultnames.js" "export $shell_env"
shell_report
if [ "$(cd "$t" && find share/applications data -type f -name '*.desktop' ! -name late.desktop -exec cksum {} + | sort)" = "$before" ]; then
	echo "  PASS no entry is written or changed"
else echo "  FAIL no entry is written or changed"; FAILS=$((FAILS + 1)); fi
[ $FAILS -eq 0 ] && echo "all ok" || echo "$FAILS failed"
exit $FAILS
