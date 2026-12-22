#!/bin/sh
# leave-out.sh DIR [LIST]: the packages of LIST (left-out.atoll) out of DIR, a directory of .debs (fetch.sh's vdebs/).
# Fails when one of the list is not there (a renamed package would come back into the image unseen), or when a package
# that stays depends on one that goes and on nothing else instead.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
D=${1:?usage: leave-out.sh DIR [LIST]}
OUT=$(sed 's/#.*//' "${2:-$here/left-out.atoll}")
for p in $OUT; do
	set -- "$D/${p}_"*.deb
	[ -f "$1" ] || { echo "leave-out: no $p in $D" >&2; exit 1; }
	rm -f "$@"
done
bad=0
for f in "$D"/*.deb; do
	for p in $OUT; do
		# one relation a line, alternatives together; only one without an alternative counts
		if dpkg-deb -f "$f" Pre-Depends Depends | sed 's/^[A-Za-z-]*://' | tr ',' '\n' | grep -v '|' | sed 's/(.*//; s/[ \t]//g; s/:.*//' | grep -qx "$p"; then
			echo "leave-out: $(basename "$f") depends on $p, which the image leaves out" >&2
			bad=1
		fi
	done
done
[ $bad = 0 ] || exit 1
echo "leave-out: without" $OUT
