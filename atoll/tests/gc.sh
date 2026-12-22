#!/bin/sh
# gc.sh: shell-atoll/gc.js runs GJS's own collection once the screen is still (gc-test.js, on gjs alone with stand-ins
# for the stage and the timers). The part finds the timer by the name GJS gives it, so the names are looked up in the
# installed libgjs first. Not checked here: a collection in a running shell.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
lib=$(ldd "$(command -v gjs)" | sed -n 's/.*libgjs\.so[^ ]* => \([^ ]*\).*/\1/p')
[ -f "$lib" ] || { echo "FAILED: no libgjs found"; exit 1; }
for name in '[gjs] Garbage Collection' '[gjs] Garbage Collection (Big Hammer)'; do
	grep -qaF "$name" "$lib" || { echo "FAILED: $lib has no timer named \"$name\""; exit 1; }
done
timeout 60 gjs -m "$here/gc-test.js" '[gjs] Garbage Collection' '[gjs] Garbage Collection (Big Hammer)' && echo "all ok"
