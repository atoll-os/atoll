#!/bin/sh
# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: The Atoll authors
#
# One service for the reminders of calendar events per session: atoll-calendar-server.service in the atoll session with an
# atoll-mobile-shell that has the phone woken, else VibeOS's vibeos-calendar-reminders. The conditions of the unit and of
# the drop-in are run against a stub systemctl and calendar servers that are only a text. systemd reads both files. Not
# checked: the units in a running session.
#
# reminders-switch.sh [DIR|PKG.deb]  the files in DIR (session/ next to tests/ by default), or as the .deb installs them
set -eu

here=$(cd "$(dirname "$0")" && pwd)
FAILS=0
ok() { echo "  ok: $*"; }
fail() { echo "  FAIL: $*"; FAILS=$((FAILS + 1)); }

src=${1:-$here/../session}
t=$(mktemp -d)
trap 'rm -rf "$t"' EXIT
u=$t/root/usr/lib/systemd/user
case $src in
*.deb) dpkg-deb -x "$src" "$t/root" ;;
*)
	mkdir -p "$u/vibeos-calendar-reminders.service.d" "$u/gnome-session@atoll.target.d"
	cp "$src/atoll-calendar-server.service" "$u/"
	cp "$src/calendar-reminders.conf" "$u/vibeos-calendar-reminders.service.d/50-atoll.conf"
	cp "$src/atoll.session.conf" "$u/gnome-session@atoll.target.d/"
	;;
esac
ours=$u/atoll-calendar-server.service
vibeos=$u/vibeos-calendar-reminders.service.d/50-atoll.conf
server=/opt/gnome-mobile/libexec/gnome-shell-calendar-server

echo "the reminders of calendar events ($src)"
[ -f "$ours" ] && [ -f "$vibeos" ] && ok "the unit and the drop-in are there" || { fail "no $ours or no $vibeos"; exit 1; }
grep -qx Wants=atoll-calendar-server.service "$u/gnome-session@atoll.target.d/"*.conf && ok "the atoll session starts the unit" ||
	fail "nothing in the atoll session wants the unit"
grep -qx "ExecStart=$server --replace" "$ours" && ok "it takes the name from Debian's calendar server" ||
	fail "the unit runs $(grep ^ExecStart "$ours")"

printf 'x\0vibeos.Wakeup\0' > "$t/new"
printf 'x\0' > "$t/old"
# runs FILE STATE SERVER: whether the condition of FILE lets its unit run with the atoll target in STATE
runs() {
	b=$t/bin-$2
	mkdir -p "$b"
	printf '#!/bin/sh\necho %s\n' "$2" > "$b/systemctl"
	chmod +x "$b/systemctl"
	c=$(sed -n "s/^ExecCondition=\/bin\/sh -c '\(.*\)'$/\1/p" "$1" | sed "s,$server,$t/$3,g")
	case $c in *"$t/$3"*) ;; *) echo "no condition on $server in $1" >&2; exit 1 ;; esac
	PATH="$b:$PATH" sh -c "$c"
}
for s in active activating reloading; do
	runs "$ours" $s new && ok "ours runs in the atoll session ($s)" || fail "ours is skipped in the atoll session ($s)"
	runs "$vibeos" $s new && fail "VibeOS's runs beside ours ($s)" || ok "VibeOS's is skipped then"
	for old in old none; do
		runs "$ours" $s $old && fail "ours runs with a calendar server that wakes nothing ($s, $old)" ||
			ok "ours is skipped with a calendar server that wakes nothing ($s, $old)"
		runs "$vibeos" $s $old && ok "VibeOS's rings then" || fail "nothing wakes the phone ($s, $old)"
	done
done
runs "$vibeos" inactive new && ok "VibeOS's session keeps its own" || fail "VibeOS's session lost its reminders"

if command -v systemd-analyze > /dev/null; then
	# the programs are not installed here
	sed -i 's,^ExecStart=.*,ExecStart=/bin/true,' "$ours"
	printf '[Service]\nExecStart=/bin/true\n' > "$u/vibeos-calendar-reminders.service"
	for f in "$ours" "$u/vibeos-calendar-reminders.service"; do
		m=$(XDG_RUNTIME_DIR=$t systemd-analyze --user --man=no verify "$f" 2>&1) && [ -z "$m" ] && ok "systemd reads ${f##*/} without a complaint" || fail "$m"
	done
fi
[ $FAILS = 0 ] || { echo "$FAILS failed"; exit 1; }
