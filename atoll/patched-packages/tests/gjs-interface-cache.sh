#!/bin/sh
# gjs-interface-cache.sh: does a D-Bus service of the installed gjs know its own methods and properties when others were
# dropped before it? gjs left the description of each in GDBus's cache, whose key is its address, and the next service at
# that address got the freed one (gjs-interface-cache.js makes 500 services one after the other).
#   EXPECT=stale  passes if some do not know them, or gjs crashes: run it so against the unpatched package first, or a pass
#                 says nothing.
# Needs gjs and dbus-daemon (dbus-run-session).
set -eu
ulimit -c 0

here=$(cd "$(dirname "$0")" && pwd)
r=0
out=$(timeout -k 5 60 dbus-run-session -- gjs -m "$here/gjs-interface-cache.js" 2>&1) || r=$?
last=$(echo "$out" | grep ' services wrong$' || true)
case ${EXPECT:-right} in
right) [ $r = 0 ] && [ "$last" = '0 of 500 services wrong' ] || r=x ;;
stale)
	# 124: it hung, which says nothing about the cache
	case $r:$last in
	0:'0 of '* | 124:* | 0:) r=x ;;
	esac
	;;
*) echo "gjs-interface-cache.sh: EXPECT is stale or right" >&2; exit 2 ;;
esac
[ $r != x ] || { echo "  FAIL, expected ${EXPECT:-right}:"; echo "$out" | tail -n 12; exit 1; }
echo "  ok, ${EXPECT:-right}: exit $r, ${last:-no count}"
