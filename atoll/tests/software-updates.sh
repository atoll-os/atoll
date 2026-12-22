#!/bin/sh
# VibeOS's Software does not send the list of installed packages to its store
# from the atoll session: the drop-in on vibeos-software-updates.service, its
# condition run against a stub systemctl on the PATH (no user manager on a
# build host or in a container), and the names it relies on in VibeOS's tree.
#
# software-updates.sh [DIR|PKG.deb]  the drop-in in DIR (session/ next to
#                                    tests/ by default), or as the .deb
#                                    installs it (unpacked with ar and tar)
set -eu

here=$(cd "$(dirname "$0")" && pwd)
FAILS=0
ok() { echo "  ok: $*"; }
fail() { echo "  FAIL: $*"; FAILS=$((FAILS + 1)); }

src=${1:-$here/../session}
data=$here/../../apps/software/data

t=$(mktemp -d)
trap 'rm -rf "$t"' EXIT

case $src in
*.deb)
	src=$(cd "$(dirname "$src")" && pwd)/$(basename "$src")
	root=$t/root
	mkdir "$root"
	(cd "$root" && m=$(ar t "$src" | grep '^data\.tar') && case $m in
		*.xz) ar p "$src" "$m" | tar -xJ ;;
		*.zst) ar p "$src" "$m" | zstd -dc | tar -x ;;
		*) ar p "$src" "$m" | tar -x ;;
		esac)
	conf=$root/usr/lib/systemd/user/vibeos-software-updates.service.d/50-atoll.conf
	;;
*)
	conf=$src/software-updates.conf
	;;
esac

echo "VibeOS Software's update check ($src)"

[ -f "$conf" ] && ok "the drop-in is there" || fail "no drop-in at $conf"
cond=$(sed -n "s/^ExecCondition=\/bin\/sh -c '\(.*\)'$/\1/p" "$conf" 2> /dev/null)
[ -n "$cond" ] && ok "it has an ExecCondition" || fail "no ExecCondition"

mkdir "$t/bin"
ln -s "$(command -v grep)" "$t/bin/grep"
# runs LINES [STATUS]: whether the check runs when systemctl lists LINES
runs() {
	printf '%s' "$1" > "$t/units"
	printf '#!/bin/sh\nwhile read -r l; do echo "$l"; done < "%s"\nexit %s\n' "$t/units" "${2:-0}" > "$t/bin/systemctl"
	chmod +x "$t/bin/systemctl"
	PATH="$t/bin" /bin/sh -c "${cond:-true}"
}
unit() { printf 'gnome-session@%s.target loaded active active GNOME Session\n ' "$1"; }

runs "$(unit atoll)" && fail "the check runs in the atoll session" || ok "skipped in the atoll session"
runs "" && fail "the check runs before a session is up" || ok "skipped before a session is up"
runs "" 1 && fail "the check runs when systemctl fails" || ok "skipped when systemctl gives no answer"
runs "$(unit vibeos)" && ok "VibeOS's session keeps it" || fail "VibeOS's session lost it"
runs "$(unit gnome)" && ok "so does GNOME's" || fail "GNOME's session lost it"

# the unit the drop-in is for is the one the timer starts, and the only unit that asks
if [ -d "$data" ]; then
	[ -f "$data/vibeos-software-updates.service.in" ] && [ -f "$data/vibeos-software-updates.timer" ] &&
		! grep -q '^Unit=' "$data/vibeos-software-updates.timer" &&
		ok "the timer starts vibeos-software-updates.service" || fail "VibeOS's timer starts another unit"
	n=$(grep -rl -- '--check-updates' "$data" | sort | tr '\n' ' ')
	[ "$n" = "$data/vibeos-software-updates.service.in " ] && ok "no other unit asks the store" || fail "asked from: $n"
fi
[ $FAILS = 0 ] || { echo "$FAILS failed"; exit 1; }
