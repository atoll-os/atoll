#!/bin/sh
# leave-out.sh: image/leave-out.sh takes the packages of image/left-out.atoll out of a directory of made-up .debs and
# nothing else, and stops the build when one is missing or still needed; fetch.sh runs it on VibeOS's packages, and no
# package of Atoll's needs or conflicts with one (a phone that has them keeps them). Needs dpkg-deb; no network.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
img=$here/../image
FAILS=0
ok() { echo "  ok: $*"; }
fail() { echo "  FAIL: $*"; FAILS=$((FAILS + 1)); }
t=$(mktemp -d)
trap 'rm -rf "$t"' EXIT
deb() { # NAME [DEPENDS]
	rm -rf "$t/p"; mkdir -p "$t/p/DEBIAN" "$t/d"
	printf 'Package: %s\nVersion: 1:0.1.8\nArchitecture: all\nMaintainer: x <x@example.org>\n%sDescription: x\n' "$1" "${2:+Depends: $2
}" > "$t/p/DEBIAN/control"
	dpkg-deb --root-owner-group -b "$t/p" "$t/d/$1_0.1.8_all.deb" > /dev/null
}
fresh() { rm -rf "$t/d"; for p in vibeos-navi vibeos-software vibeos-vibe vibeos-software-extra vibeos-files; do deb $p; done; }
have() { (cd "$t/d" && ls | sed 's/_.*//' | tr '\n' ' '); }

echo "the packages Atoll's image leaves out:"
l=$(sed 's/#.*//' "$img/left-out.atoll" | sed '/^$/d' | sort | tr '\n' ' ')
[ "$l" = "vibeos-navi vibeos-software vibeos-vibe " ] && ok "the list: $l" || fail "the list: $l"
fresh
sh "$img/leave-out.sh" "$t/d" > /dev/null && [ "$(have)" = "vibeos-files vibeos-software-extra " ] && ok "they go, the others stay" || fail "left: $(have)"
fresh; rm "$t/d/vibeos-navi_0.1.8_all.deb"
sh "$img/leave-out.sh" "$t/d" > /dev/null 2>&1 && fail "a missing one passes" || ok "one that is not there stops the build"
fresh; deb vibeos-files "libc6, vibeos-vibe (>= 1:0.1.8), x"
sh "$img/leave-out.sh" "$t/d" > /dev/null 2>&1 && fail "a package that needs one passes" || ok "a package that needs one stops the build"
fresh; deb vibeos-files "libc6, vibeos-vibe | x, vibeos-software-extra"
sh "$img/leave-out.sh" "$t/d" > /dev/null 2>&1 && ok "one with an alternative does not" || fail "an alternative stops the build"
grep -q 'leave-out.sh" "$OUT/vdebs"$' "$img/fetch.sh" && ok "fetch.sh runs it on VibeOS's packages" || fail "fetch.sh does not run it"
for p in $l; do
	grep -qE "(^|[ ,|])$p([ ,(]|\$)" "$here/../debian/control" && fail "debian/control names $p" || ok "no package of Atoll's names $p"
done
[ $FAILS -eq 0 ] && echo "all ok" || echo "$FAILS failed"
exit $FAILS
