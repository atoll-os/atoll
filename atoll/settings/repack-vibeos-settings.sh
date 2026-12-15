#!/bin/sh
# repack-vibeos-settings.sh DEB OUTDIR: VibeOS's vibeos-settings package made to install next to the GNOME Settings fork
# (atoll/settings/build.sh), as VERSION+atollN. Needs dpkg-deb; no root.
#
# VibeOS Settings replaces GNOME Settings: its package Conflicts with, Replaces and Provides gnome-control-center, and
# ships GNOME's command, its desktop entries and its D-Bus name (org.gnome.Settings). In Atoll's image the fork owns
# those, so the repack
#   - drops Conflicts, Replaces and Provides of gnome-control-center from the control file,
#   - removes /usr/bin/gnome-control-center, org.gnome.Settings.desktop, org.gnome.Settings.service and the
#     gnome-*-panel.desktop entries (GNOME's panels, which open VibeOS Settings' pages), and their md5sums lines,
#   - raises the version by +atoll1, which still satisfies every "vibeos-settings (>= 1:0.1.8)" of VibeOS's packages.
# Everything else is VibeOS's as released: /usr/bin/vibeos-settings, vibeos.Settings.desktop and the D-Bus service
# vibeos.Settings. VibeOS Settings' own code still claims org.gnome.Settings on the session bus while it runs
# (apps/settings/src/main.c): the Atoll session never starts it (it is hidden there), so the fork keeps that name.
#
# ATOLL_REV (1): N of +atollN. Prints the path of the new package.
set -eu
deb=${1:?usage: repack-vibeos-settings.sh DEB OUTDIR}
out=${2:?usage: repack-vibeos-settings.sh DEB OUTDIR}
rev=${ATOLL_REV:-1}
mkdir -p "$out"
out=$(cd "$out" && pwd)
w=$(mktemp -d)
trap 'rm -rf "$w"' EXIT
dpkg-deb -R "$deb" "$w/pkg"
c=$w/pkg/DEBIAN/control
[ "$(sed -n 's/^Package: //p' "$c")" = vibeos-settings ] || { echo "repack: $deb is not vibeos-settings" >&2; exit 1; }
ver=$(sed -n 's/^Version: //p' "$c")
case $ver in *+atoll*) echo "repack: $deb is already $ver" >&2; exit 1 ;; esac

# a control field is its line and the continuation lines (blank-indented) after it
awk -v v="$ver+atoll$rev" '
	/^[ \t]/ { if (!skip) print; next }
	{ skip = ($0 ~ /^(Conflicts|Replaces|Provides):/) }
	skip { next }
	/^Version:/ { print "Version: " v; next }
	{ print }
' "$c" > "$c.new"
mv "$c.new" "$c"

gone=0
for f in usr/bin/gnome-control-center usr/share/applications/org.gnome.Settings.desktop \
	usr/share/dbus-1/services/org.gnome.Settings.service $(cd "$w/pkg" && ls usr/share/applications/gnome-*-panel.desktop 2> /dev/null || true); do
	[ -e "$w/pkg/$f" ] || continue
	rm -f "$w/pkg/$f"
	gone=$((gone + 1))
done
[ "$gone" -ge 3 ] || { echo "repack: only $gone of GNOME Settings' files were in $deb" >&2; exit 1; }
# md5sums again, for the files that are left (dpkg lists regular files only)
(cd "$w/pkg" && find . -type f ! -path './DEBIAN/*' -printf '%P\n' | LC_ALL=C sort | xargs -d '\n' md5sum > DEBIAN/md5sums)

arch=$(sed -n 's/^Architecture: //p' "$c")
new=$out/vibeos-settings_${ver#*:}+atoll${rev}_$arch.deb
dpkg-deb --root-owner-group -Zxz -b "$w/pkg" "$new" > /dev/null
echo "$new"
