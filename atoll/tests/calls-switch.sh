#!/bin/sh
# One call service per session: in the atoll session GNOME Calls' daemon, and
# VibeOS's call service only while Calls is not installed; in VibeOS's session
# VibeOS's service alone. The two drop-ins' conditions are run against a stub
# systemctl and a stub gnome-calls on the PATH (no user manager on a build
# host or in a container).
#
# calls-switch.sh [DIR|PKG.deb]  the drop-ins in DIR (session/ next to tests/
#                                by default), or as the .deb installs them
#                                (unpacked with ar and tar, no dpkg needed)
set -eu

here=$(cd "$(dirname "$0")" && pwd)
FAILS=0
ok() { echo "  ok: $*"; }
fail() { echo "  FAIL: $*"; FAILS=$((FAILS + 1)); }

src=${1:-$here/../session}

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
	vibeos=$root/usr/lib/systemd/user/vibeos-dialer-calls.service.d/50-atoll.conf
	calls=$root/usr/lib/systemd/user/calls-daemon.service.d/50-atoll.conf
	;;
*)
	vibeos=$src/dialer-calls.conf
	calls=$src/calls-daemon.conf
	;;
esac

echo "the call services ($src)"

[ -f "$vibeos" ] && ok "the drop-in on vibeos-dialer-calls.service is there" || fail "no drop-in at $vibeos"
[ -f "$calls" ] && ok "the drop-in on calls-daemon.service is there" || fail "no drop-in at $calls"

cond() { sed -n "s/^ExecCondition=\/bin\/sh -c '\(.*\)'$/\1/p" "$1" 2> /dev/null; }
# runs: whether the condition of FILE lets its unit run with the atoll target
# in STATE and, with "calls", a gnome-calls on the PATH
runs() {
	b=$t/bin-$$-$2-${3:-none}
	mkdir -p "$b"
	printf '#!/bin/sh\necho %s\n' "$2" > "$b/systemctl"
	chmod +x "$b/systemctl"
	[ "${3:-}" = calls ] && printf '#!/bin/sh\n' > "$b/gnome-calls" && chmod +x "$b/gnome-calls"
	# only grep beside the stubs: a gnome-calls installed on the host is not seen
	ln -sf "$(command -v grep)" "$b/grep"
	PATH="$b" "$(command -v sh)" -c "$(cond "$1")"
}

[ -n "$(cond "$vibeos")" ] && [ -n "$(cond "$calls")" ] && ok "both have an ExecCondition" ||
	fail "an ExecCondition is missing"
for s in active activating reloading; do
	runs "$vibeos" $s calls && fail "VibeOS's service runs in the atoll session ($s) next to Calls" ||
		ok "VibeOS's service skipped in the atoll session ($s) with Calls installed"
	runs "$vibeos" $s && ok "VibeOS's service runs in the atoll session ($s) without Calls" ||
		fail "the atoll session ($s) without Calls has no call service"
	runs "$calls" $s calls && ok "Calls' daemon runs in the atoll session ($s)" ||
		fail "Calls' daemon skipped in the atoll session ($s)"
done
runs "$vibeos" inactive calls && ok "VibeOS's session keeps its service, Calls installed or not" ||
	fail "VibeOS's session lost its call service"
runs "$calls" inactive calls && fail "Calls' daemon runs in VibeOS's session" || ok "Calls' daemon skipped in VibeOS's session"
[ $FAILS = 0 ] || { echo "$FAILS failed"; exit 1; }
