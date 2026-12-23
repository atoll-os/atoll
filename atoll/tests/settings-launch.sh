#!/bin/sh
# settings-launch.sh: shell@atoll stands on its own, and the Atoll session opens GNOME Settings (the fork), never VibeOS
# Settings. Every module it imports is in shell-atoll/ and in the package's install list, no part comes from VibeOS's
# extension (whose settings.js starts vibeos-settings whenever that binary is on PATH), and nothing of Atoll's own names
# vibeos-settings or vibeos.Settings. The shell's own gear, tiles and "App info" are GNOME Shell Mobile's, which open
# org.gnome.Settings. No network, no shell.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
ext=$here/../shell-atoll
list=$here/../debian/gnome-shell-extension-atoll.install
FAILS=0
ok() { echo "  ok: $*"; }
fail() { echo "  FAIL: $*"; FAILS=$((FAILS + 1)); }

imports=$(sed -n "s/.*\(from\|import\) *(*['\"\`]\(\.[^'\"\`]*\|file:[^'\"\`]*\|[^'\"\`]*\${[^'\"\`]*\)['\"\`].*/\2/p" "$ext"/*.js |
	grep -v '^resource:' | sort -u)
n=$(echo "$imports" | wc -l)
[ "$n" -ge 30 ] && ok "$n modules imported" || fail "only $n imports found: update this test"
bad=$(for i in $imports; do case $i in ./*/*|../*|[!.]*) echo "$i" ;; *) [ -f "$ext/$i" ] || echo "$i" ;; esac; done)
[ -z "$bad" ] && ok "all of them in shell-atoll/" || fail "imported from elsewhere, or missing: $bad"
bad=$(for i in extension.js metadata.json $imports; do grep -q "^shell-atoll/${i#./} " "$list" || echo "$i"; done)
[ -z "$bad" ] && ok "and installed by the package" || fail "not in $(basename "$list"): $bad"
bad=$(grep -l "get_child('shell@vibeos')\|vibeos-settings\|vibeos\.Settings" "$ext"/*.js || true)
[ -z "$bad" ] && ok "none opens VibeOS's extension or VibeOS Settings" || fail "names VibeOS's extension or Settings: $bad"
[ $FAILS -eq 0 ] && echo "all ok" || echo "$FAILS failed"
exit $FAILS
