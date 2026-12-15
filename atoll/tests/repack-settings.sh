#!/bin/sh
# repack-settings.sh [DEB]: atoll/settings/repack-vibeos-settings.sh makes VibeOS's vibeos-settings install next to the
# GNOME Settings fork: the package at +atoll1 without Conflicts, Replaces and Provides of gnome-control-center, without
# the files the fork owns (the command, org.gnome.Settings's desktop entry and D-Bus service, the panel entries), with
# everything else as released and md5sums that match. Runs on a made-up package; with DEB (the released
# vibeos-settings) also on that one, and then the fork's own file names must not clash with it. Needs dpkg-deb.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
script=$here/../settings/repack-vibeos-settings.sh
FAILS=0
ok() { echo "  ok: $*"; }
fail() { echo "  FAIL: $*"; FAILS=$((FAILS + 1)); }
check() { if eval "$2"; then ok "$1"; else fail "$1"; fi; }
t=$(mktemp -d)
trap 'rm -rf "$t"' EXIT

mk="$t/in/pkg"
mkdir -p "$mk/DEBIAN" "$mk/usr/bin" "$mk/usr/share/applications" "$mk/usr/share/dbus-1/services"
printf 'Package: vibeos-settings\nSource: vibeos\nVersion: 1:0.1.8\nArchitecture: arm64\nMaintainer: x <x@example.org>\nDepends: python3\nConflicts: gnome-control-center\nBreaks: openssh-server (<< 1:9.8p1)\nReplaces: gnome-control-center\nProvides: gnome-control-center (= 1:99)\nRecommends: accountsservice,\n gnome-control-center-data\nDescription: settings app\n VibeOS Settings.\n' > "$mk/DEBIAN/control"
echo 'exec vibeos-settings' > "$mk/usr/bin/gnome-control-center"; echo 'exec true' > "$mk/usr/bin/vibeos-settings"
chmod 755 "$mk"/usr/bin/*
for f in org.gnome.Settings.desktop gnome-wifi-panel.desktop gnome-users-panel.desktop vibeos.Settings.desktop; do echo "[Desktop Entry]" > "$mk/usr/share/applications/$f"; done
printf '[D-BUS Service]\nName=org.gnome.Settings\n' > "$mk/usr/share/dbus-1/services/org.gnome.Settings.service"
printf '[D-BUS Service]\nName=vibeos.Settings\n' > "$mk/usr/share/dbus-1/services/vibeos.Settings.service"
(cd "$mk" && find . -type f ! -path './DEBIAN/*' -printf '%P\n' | xargs md5sum > DEBIAN/md5sums)
dpkg-deb --root-owner-group -b "$mk" "$t/in/vibeos-settings_0.1.8_arm64.deb" > /dev/null

# verify DEB: the properties of a repack of it, in $t/$2
verify() {
	deb=$1 d=$t/$2
	new=$(sh "$script" "$deb" "$t/out-$2")
	check "$2: the package is $(basename "$new")" "[ \"\$(dpkg-deb -f '$new' Package)\" = vibeos-settings ] && [ \"\$(dpkg-deb -f '$new' Version)\" = 1:0.1.8+atoll1 ]"
	check "$2: no Conflicts, Replaces or Provides" "[ -z \"\$(dpkg-deb -f '$new' Conflicts Replaces Provides)\" ]"
	check "$2: Depends, Breaks and Recommends kept" "[ -n \"\$(dpkg-deb -f '$new' Depends)\" ] && dpkg-deb -f '$new' Breaks | grep -q openssh-server && dpkg-deb -f '$new' Recommends | grep -q accountsservice"
	check "$2: the Provides line's continuation is gone with it, the field after it is not" "dpkg-deb -f '$new' Recommends | grep -q gnome-control-center-data"
	dpkg-deb -x "$new" "$d"
	dpkg-deb -e "$new" "$d/DEBIAN"
	left=$(cd "$d" && ls usr/bin/gnome-control-center usr/share/applications/org.gnome.Settings.desktop \
		usr/share/dbus-1/services/org.gnome.Settings.service usr/share/applications/gnome-*-panel.desktop 2> /dev/null || true)
	check "$2: the fork's files are gone ($left)" "[ -z '$left' ]"
	check "$2: VibeOS Settings' own files are not" "[ -x '$d/usr/bin/vibeos-settings' ] && [ -f '$d/usr/share/applications/vibeos.Settings.desktop' ] && [ -f '$d/usr/share/dbus-1/services/vibeos.Settings.service' ]"
	check "$2: md5sums match the files" "(cd '$d' && md5sum --quiet -c DEBIAN/md5sums)"
	listed=$(grep -E ' usr/bin/gnome-control-center$| usr/share/(applications|dbus-1/services)/(org\.gnome\.Settings|gnome-.*-panel)' "$d/DEBIAN/md5sums" || true)
	check "$2: md5sums lists none of the removed files ($listed)" "[ -z '$listed' ]"
	check "$2: files owned by root" "dpkg-deb -c '$new' | awk '\$2 != \"root/root\"' | wc -l | grep -qx 0"
	check "$2: repacking its own result is refused" "! sh '$script' '$new' '$t/again' 2> /dev/null"
}
echo "a made-up vibeos-settings:"
verify "$t/in/vibeos-settings_0.1.8_arm64.deb" fake
if [ -n "${1:-}" ]; then
	echo "the released package:"
	verify "$1" real
	if [ -f "$t/real/usr/share/applications/vibeos.Settings.desktop" ]; then
		ok "vibeos.Settings.desktop is there for the app grid to hide"
	else fail "the released package has no vibeos.Settings.desktop"; fi
fi
[ $FAILS -eq 0 ] && echo "all ok" || echo "$FAILS failed"
exit $FAILS
