#!/bin/sh
# debian-out.sh ROOT: the packages of debian-out.atoll out of the base image mounted at ROOT, and what only they need
# (system.sh, root, before image/build-system.sh). Only the metapackage gnome-core may go with them: build-system.sh
# would remove it anyway, and as there, what it needs stays and is marked manual.
# A package of the list that is not installed is fine. Stops the build when apt would remove anything else that needs
# one, or when one, or anything of LibreOffice, is still there at the end.
#   APT, APTMARK, QUERY: commands tests/debian-out.sh puts in the place of the image's apt-get, apt-mark and dpkg-query
set -eu
here=$(cd "$(dirname "$0")" && pwd)
M=${1:?usage: debian-out.sh ROOT}
in_image() { chroot "$M" /usr/bin/env -i PATH=/usr/sbin:/usr/bin:/sbin:/bin LC_ALL=C.UTF-8 DEBIAN_FRONTEND=noninteractive "$@"; }
apt() { if [ -n "${APT:-}" ]; then "$APT" "$@"; else in_image apt-get "$@"; fi; }
mark() { if [ -n "${APTMARK:-}" ]; then "$APTMARK" "$@"; else in_image apt-mark "$@"; fi; }
query() { if [ -n "${QUERY:-}" ]; then "$QUERY" "$@"; else in_image dpkg-query "$@"; fi; }
# those of the packages given that are installed
installed() {
	for p; do
		case "$(query -W -f '${db:Status-Abbrev}' "$p" 2>/dev/null || true)" in ?i*) echo "$p" ;; esac
	done
}
removed() { sed -n 's/^\(Remv\|Purg\) \([^ :]*\).*/\2/p' | LC_ALL=C sort -u; }

L=$(sed 's/#.*//' "$here/debian-out.atoll" | sed '/^$/d')
OUT=$(installed $L)
office() { query -W -f '${db:Status-Abbrev} ${Package}\n' 'libreoffice*' 'liblibreoffice*' 2>/dev/null | awk '$1 ~ /^.i/ { print $NF }'; }
[ -n "$OUT$(office)" ] || { echo "debian-out: nothing of it in the base"; exit 0; }
more=$(apt -s remove $OUT | removed | grep -vxF "$(printf '%s\n' $L gnome-core)" || true)
[ -z "$more" ] || { echo "debian-out: apt would remove more:" $more >&2; exit 1; }

# what gnome-core asks for stays without it, and so does what nothing needed before
KEEP=$(query -W -f '${Pre-Depends}, ${Depends}, ${Recommends}\n' gnome-core 2>/dev/null | tr ',|' '\n\n' |
	sed 's/(.*//; s/:.*//; s/[ \t]//g; /^$/d' | LC_ALL=C sort -u | grep -vxF "$L" || true)
KEEP="$(installed $KEEP) $(apt -s autoremove | removed | grep -vxF "$L" || true)"
[ -z "${KEEP# }" ] || mark manual $KEEP > /dev/null
gone=$(apt -s --autoremove remove $OUT | removed)
apt -y -q --autoremove remove $OUT
left="$(installed $L) $(office)"
[ -z "${left# }" ] || { echo "debian-out: still installed:" $left >&2; exit 1; }
echo "debian-out: removed" $gone
