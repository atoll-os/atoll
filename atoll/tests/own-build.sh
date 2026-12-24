#!/bin/sh
# own-build.sh: which versions the system image accepts for Atoll's builds (atoll/image/own-build.sh)
set -eu
here=$(cd "$(dirname "$0")" && pwd)
. "$here/../image/own-build.sh"
FAILS=0
t() { if own_build "$2" "$3"; then r=yes; else r=no; fi; if [ "$r" = "$1" ]; then echo "  ok: '$2' for $3: $r"; else echo "  FAIL: '$2' for $3: $r"; FAILS=$((FAILS + 1)); fi; }
t yes 51.3-1+atoll1 51.3-1+atoll1
t yes 51.3-1+atoll3 51.3-1+atoll1
t yes 51.4-1+atoll1 51.3-1+atoll3
t no 51.3-1+atoll1 51.3-1+atoll3
t no 51.4-1 51.3-1+atoll1
t no '' 51.3-1+atoll1
t yes 51.0-1+b1+atoll3 51.0-1+atoll2
t no 51.0-1+b1 51.0-1+atoll2
t no 51.0-1+b2 51.0-1+b1+atoll3
t yes 1.58.2-1+fajita1 1.58.1-1+fajita1
t no 1.58.2-1 1.58.1-1+fajita1
t no 51.2-1 51.1-1+next202612130119
t yes 0.0.4-1 0.0.3-1
while read -r k p want; do
	[ "$k" = pkg ] || continue
	own_build "$want" "$want" || { echo "  FAIL: $p $want is not accepted as itself"; FAILS=$((FAILS + 1)); }
done < "$here/../image/archive-builds.atoll"
[ "$FAILS" = 0 ] && echo "own-build: passed" || { echo "own-build: $FAILS failed"; exit 1; }
