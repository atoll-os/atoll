#!/bin/sh
# viewers.sh (Debian sid with apt lists): the app GLib opens a file with in the Atoll session, for files of the kinds a
# phone gets. Asked with the desktop files of the packages themselves (downloaded, not installed), Debian's list of
# defaults (gnome-session-common), VibeOS's two lists and its Video Player, which come before Debian's, and what
# atoll-hide-replaced-apps makes of the role table. Every app of a viewer row (session/apps) has to open something here,
# but not one for links (Curlew, which Debian does not have: sms-switch.sh).
# Needs desktop-file-utils, libglib2.0-bin and shared-mime-info.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
root=$here/../..
FAILS=0
ok() { echo "  ok: $*"; }
fail() { echo "  FAIL: $*"; FAILS=$((FAILS + 1)); }
t=$(mktemp -d)
trap 'rm -rf "$t"' EXIT
table=${TABLE:-$here/../session/apps}
viewers=$(sed 's/#.*//' "$here/../session/apps" | awk '$2 == "viewer" && $6 !~ /^x-scheme-handler/ { print $3 }')

mkdir -p "$t/debs" "$t/usr/share/applications" "$t/etc/xdg" "$t/bin" "$t/files"
(cd "$t/debs" && apt-get -qq download $viewers gnome-session-common nautilus 2> "$t/apt.log") || { cat "$t/apt.log" >&2; exit 1; }
for d in "$t"/debs/*.deb; do
	dpkg-deb --fsys-tarfile "$d" | tar -x -C "$t" --wildcards './usr/share/applications/*'
done
A=$t/usr/share/applications
cp "$root/apps/video/data/vibeos.Video.desktop.in" "$A/vibeos.Video.desktop"
cp "$root/session/gnome-mimeapps.list" "$t/etc/xdg/gnome-mimeapps.list"
cp "$root/apps/video/data/mimeapps.list" "$t/etc/xdg/mimeapps.list"
update-desktop-database "$A"
# GLib leaves out an entry whose program is not there
for x in $(sed -nE 's/^(Try)?Exec=([^ ]*).*/\2/p' "$A"/*.desktop | sort -u); do ln -sf /bin/true "$t/bin/$(basename "$x")"; done
ATOLL_APPS_TABLE=$table ATOLL_APPS_DIR=$A ATOLL_DATA_DIR=$t/atoll sh "$here/../session/atoll-hide-replaced-apps"

g() {
	env PATH="$t/bin:$PATH" HOME="$t" LC_ALL=C.UTF-8 XDG_CURRENT_DESKTOP=GNOME XDG_CONFIG_DIRS="$t/atoll/xdg:$t/etc/xdg" \
		XDG_DATA_DIRS="$t/atoll:$t/usr/share:/usr/share" gio "$@"
}
echo "the app that opens a file:"
while read -r name app; do
	echo x > "$t/files/$name" # an empty one is application/x-zerosize; this has the type its name gives
	type=$(g info -a standard::fast-content-type "$t/files/$name" | sed -n 's/.*fast-content-type: //p')
	got=$(g mime "$type" | sed -n '1s/^Default application for .*: //p')
	[ "$got" = "$app.desktop" ] && ok "$name ($type): $app" || fail "$name ($type): ${got:-nothing}, not $app"
	echo "$app.desktop" >> "$t/opened"
done <<EOF
a.jpg org.gnome.Loupe
a.png org.gnome.Loupe
a.heic org.gnome.Loupe
a.avif org.gnome.Loupe
a.webp org.gnome.Loupe
a.gif org.gnome.Loupe
a.svg org.gnome.Loupe
a.pdf org.gnome.Papers
a.txt org.gnome.TextEditor
a.md org.gnome.TextEditor
a.csv org.gnome.TextEditor
a.json org.gnome.TextEditor
a.log org.gnome.TextEditor
a.mp4 org.gnome.Showtime
a.mov org.gnome.Showtime
a.webm org.gnome.Showtime
a.mkv org.gnome.Showtime
a.avi org.gnome.Showtime
a.3gp org.gnome.Showtime
a.mp3 com.github.neithern.g4music
a.m4a com.github.neithern.g4music
a.ogg com.github.neithern.g4music
a.opus com.github.neithern.g4music
a.flac com.github.neithern.g4music
a.wav com.github.neithern.g4music
EOF
for d in $(sed 's/#.*//' "$here/../session/apps" | awk '$2 == "viewer" && $6 !~ /^x-scheme-handler/ { print $4 }'); do
	grep -qx "$d" "$t/opened" || fail "no file here is opened with $d"
done
[ "$(g mime inode/directory | sed -n '1s/^Default application for .*: //p')" = org.gnome.Nautilus.desktop ] &&
	ok "a folder still opens in Files" || fail "a folder does not open in Files"
[ $FAILS -eq 0 ] && echo "all ok" || echo "$FAILS failed"
exit $FAILS
