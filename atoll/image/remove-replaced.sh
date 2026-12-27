#!/bin/sh
# remove-replaced.sh ROOT: the packages of replaced.atoll out of the image mounted at ROOT (system.sh, root).
# Stops the build when one is not installed (a renamed package would stay unseen), when the app that has its place is
# not there, or when apt would remove anything else with them. The home screen of VibeOS's session names apps by their
# desktop file: it gets the ones that took the places.
#   APT, STATUS: commands tests/remove-replaced.sh puts in the place of the image's apt-get and dpkg-query
set -eu
here=$(cd "$(dirname "$0")" && pwd)
M=${1:?usage: remove-replaced.sh ROOT}
L=$(sed 's/#.*//' "$here/replaced.atoll" | sed '/^$/d')
apt() {
	if [ -n "${APT:-}" ]; then "$APT" "$@"
	else chroot "$M" /usr/bin/env -i PATH=/usr/sbin:/usr/bin:/sbin:/bin DEBIAN_FRONTEND=noninteractive apt-get "$@"; fi
}
status() {
	if [ -n "${STATUS:-}" ]; then "$STATUS" "$1" || true
	else chroot "$M" dpkg-query -W -f '${db:Status-Abbrev}' "$1" 2>/dev/null || true; fi
}
# "vibeos.X.desktop REPLACEMENT" of a package; the first row counts (the Video Player has two, video and music)
row() {
	sed 's/#.*//' "$here/../session/apps" |
		awk -v p="${1#vibeos-}" '!n && ($2 == "switch" || $2 == "viewer") && tolower($5) == "vibeos." p ".desktop" { print $5, $4; n = 1 }'
}

for p in $L; do
	[ "$(status "$p")" = "ii " ] || { echo "remove-replaced: $p is not installed" >&2; exit 1; }
	r=$(row "$p")
	[ -n "$r" ] || { echo "remove-replaced: session/apps has nothing for $p" >&2; exit 1; }
	[ -f "$M/usr/share/applications/${r#* }" ] || { echo "remove-replaced: no ${r#* }, which has the place of $p" >&2; exit 1; }
done
plan=$(apt -s remove $L | sed -n 's/^\(Remv\|Purg\|Inst\) \([^ ]*\).*/\2/p' | sort)
[ "$plan" = "$(printf '%s\n' $L | sort)" ] ||
	{ echo "remove-replaced: apt would not remove just these, but:" $plan >&2; exit 1; }
apt -y -q remove $L
for p in $L; do
	[ "$(status "$p")" != "ii " ] || { echo "remove-replaced: $p is still installed" >&2; exit 1; }
	r=$(row "$p")
	[ ! -f "$M/etc/xdg/vibeos-launcher/layout.json" ] || sed -i "s/\"${r% *}\"/\"${r#* }\"/" "$M/etc/xdg/vibeos-launcher/layout.json"
done
echo "system: without VibeOS's replaced apps:" $L
