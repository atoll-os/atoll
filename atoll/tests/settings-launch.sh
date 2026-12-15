#!/bin/sh
# settings-launch.sh: the Atoll session opens GNOME Settings (the fork), never VibeOS Settings. VibeOS's
# extension/settings.js starts vibeos-settings whenever that binary is on PATH, and the package stays installed next to
# the fork; so none of the VibeOS modules shell@atoll imports (extension.js's PARTS, with everything they import in turn)
# may import settings.js, and nothing of Atoll's own may name vibeos-settings or vibeos.Settings. The shell's own gear,
# tiles and "App info" are GNOME Shell Mobile's, which open org.gnome.Settings. No network, no shell.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
root=$here/../..
FAILS=0
ok() { echo "  ok: $*"; }
fail() { echo "  FAIL: $*"; FAILS=$((FAILS + 1)); }
t=$(mktemp -d)
trap 'rm -rf "$t"' EXIT
ext=$root/extension

# the files of PARTS: the second element of each entry, as a quoted *.js
sed -n '/^const PARTS = \[/,/^\];/p' "$here/../shell-atoll/extension.js" | sed 's|//.*||' |
	grep -oE "^    \['[a-z]+', '[a-z/]+\.js'" | sed "s/.*, '//; s/'//" | sort -u > "$t/todo"
n=$(wc -l < "$t/todo")
[ "$n" -ge 8 ] && ok "$n VibeOS modules in PARTS" || fail "only $n VibeOS modules found in PARTS"
: > "$t/seen"
while [ -s "$t/todo" ]; do
	f=$(head -n 1 "$t/todo"); sed -i 1d "$t/todo"
	grep -qxF "$f" "$t/seen" && continue
	echo "$f" >> "$t/seen"
	# keyboard/motion.js is optional: shell@atoll takes it only where the installed shell@vibeos has it
	[ -f "$ext/$f" ] || { echo "  (no $f in extension/)"; continue; }
	d=$(dirname "$f")
	for i in $(grep -oE "from '\.[^']*'" "$ext/$f" | sed "s/from '//; s/'\$//"); do
		( cd "$ext/$d" && realpath -m --relative-to="$ext" "$i" ) >> "$t/todo"
	done
done
echo "  ($(wc -l < "$t/seen") modules with what they import)"
if grep -qxF settings.js "$t/seen"; then fail "settings.js is imported by: $(cd "$ext" && grep -l "settings.js'" $(cat "$t/seen") 2> /dev/null | tr '\n' ' ')"; else ok "none of them imports settings.js"; fi
bad=$(cd "$ext" && for f in $(cat "$t/seen"); do [ -f "$f" ] && sed 's|//.*||' "$f" | grep -q "vibeos-settings\|vibeos\.Settings" && echo "$f"; done || true)
[ -z "$bad" ] && ok "none of them names vibeos-settings or vibeos.Settings" || fail "names VibeOS Settings: $bad"
bad=$(grep -l "vibeos-settings\|vibeos\.Settings" "$here"/../shell-atoll/*.js 2> /dev/null || true)
[ -z "$bad" ] && ok "Atoll's own parts never name VibeOS Settings" || fail "shell-atoll names VibeOS Settings: $bad"
# the check can fail: settings.js is what the modules that open Settings import
grep -q "import {.*} from './settings.js'" "$ext/qs.js" && ok "qs.js, which does open Settings, imports it (so the check sees such an import)" || fail "qs.js no longer imports settings.js: update this test"
[ $FAILS -eq 0 ] && echo "all ok" || echo "$FAILS failed"
exit $FAILS
