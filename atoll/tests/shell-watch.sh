#!/bin/sh
# atoll-shell-watch: a GNOME Shell whose main thread is gone (a zombie leader with live threads, atoll-os/atoll#151)
# is killed through its unit at the second check in a row, and nothing else is. Against a stub systemctl and a stand-in
# /proc, then against a real process whose main thread called pthread_exit. Also the files that start it with the
# atoll session.
#
# shell-watch.sh [DIR|PKG.deb]  the watch in DIR (session/ next to tests/ by default), or as the .deb installs it
#                               (unpacked with ar and tar, no dpkg needed)
set -eu

here=$(cd "$(dirname "$0")" && pwd)
FAILS=0
ok() { echo "  ok: $*"; }
fail() { echo "  FAIL: $*"; FAILS=$((FAILS + 1)); }

src=${1:-$here/../session}

t=$(mktemp -d)
standin=
trap '[ -z "$standin" ] || kill -9 "$standin" 2>/dev/null; rm -rf "$t"' EXIT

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
	watch=$root/usr/libexec/atoll-shell-watch
	unit=$root/usr/lib/systemd/user/atoll-shell-watch.service
	conf=$root/usr/lib/systemd/user/gnome-session@atoll.target.d/atoll.session.conf
	;;
*)
	watch=$src/atoll-shell-watch
	unit=$src/atoll-shell-watch.service
	conf=$src/atoll.session.conf
	;;
esac

echo "shell watch ($src)"

[ -x "$watch" ] && ok "atoll-shell-watch is there, executable" || fail "no executable atoll-shell-watch"
[ -f "$unit" ] && grep -q '^ExecStart=/usr/libexec/atoll-shell-watch org.gnome.Shell@atoll.service$' "$unit" &&
	ok "the unit watches the atoll shell's unit" || fail "the unit does not run the watch on org.gnome.Shell@atoll.service"
grep -q '^PartOf=gnome-session@atoll.target$' "$unit" 2>/dev/null &&
	ok "the unit stops with the session" || fail "the unit is not PartOf the atoll session"
grep -q '^Wants=atoll-shell-watch.service$' "$conf" 2>/dev/null &&
	ok "the atoll session wants the watch" || fail "the atoll session does not start the watch"

# the stub: "show" answers MainPID from $STUB_PIDS, one line per call (the last one repeats); "kill" is logged, and
# with STUB_KILL_PID it kills that process for real, as systemd would
mkdir "$t/bin"
cat >"$t/bin/systemctl" <<'EOF'
#!/bin/sh
case $2 in
show)
	n=$(($(cat "$STUB_N" 2>/dev/null || echo 0) + 1))
	echo $n >"$STUB_N"
	sed -n "${n}p" "$STUB_PIDS" | grep . || tail -n 1 "$STUB_PIDS"
	;;
kill)
	echo "$*" >>"$STUB_KILLS"
	[ -z "${STUB_KILL_PID:-}" ] || kill -9 "$STUB_KILL_PID"
	;;
esac
EOF
chmod +x "$t/bin/systemctl"

# proc PID STATE TASKS: a stand-in /proc entry
proc() {
	mkdir -p "$t/proc/$1/task"
	printf 'Name:\tgnome-shell\nState:\t%s\n' "$2" >"$t/proc/$1/status"
	i=0
	while [ $i -lt "$3" ]; do mkdir -p "$t/proc/$1/task/$(($1 + i))"; i=$((i + 1)); done
}
proc 100 'S (sleeping)' 31
proc 200 'Z (zombie)' 31
proc 300 'Z (zombie)' 1
proc 400 'Z (zombie)' 2

# run NAME CHECKS PID...: the watch for CHECKS checks with MainPID answered PID, PID, ...; prints the kills
run() {
	name=$1 checks=$2
	shift 2
	printf '%s\n' "$@" >"$t/pids.$name"
	: >"$t/kills.$name"
	env ATOLL_SYSTEMCTL="$t/bin/systemctl" ATOLL_PROC="$t/proc" ATOLL_SHELL_WATCH_INTERVAL=0 \
		ATOLL_SHELL_WATCH_CHECKS="$checks" STUB_PIDS="$t/pids.$name" STUB_N="$t/n.$name" \
		STUB_KILLS="$t/kills.$name" "$watch" org.gnome.Shell@atoll.service 2>"$t/err.$name"
	cat "$t/kills.$name"
}

[ -z "$(run healthy 4 100)" ] && ok "a running shell is left alone" || fail "a running shell was killed"
[ -z "$(run once 1 200)" ] && ok "one check alone does not kill" || fail "killed at the first sight"
k=$(run headless 2 200)
[ "$k" = "--user kill --signal=SIGKILL org.gnome.Shell@atoll.service" ] &&
	ok "a headless shell seen twice is killed through its unit" || fail "headless shell: kills '$k'"
grep -q 'lost its main thread' "$t/err.headless" &&
	ok "the kill is logged" || fail "the kill is not logged"
[ "$(run again 5 200 | wc -l)" = 2 ] &&
	ok "after a kill it counts from the start again" || fail "kills over 5 checks: not 2"
[ -z "$(run exiting 4 300)" ] && ok "a zombie without other threads (a normal exit) is left alone" ||
	fail "a normally exiting shell was killed"
[ -n "$(run twothreads 2 400)" ] && ok "one thread left besides the leader is enough" ||
	fail "a leader with one live thread is missed"
[ -z "$(run changed 4 200 100 200 100)" ] && ok "a headless look that does not repeat does not kill" ||
	fail "killed on two looks that were not in a row"
[ -z "$(run newpid 2 200 400)" ] && ok "a new MainPID starts over" || fail "killed across two different processes"
[ -z "$(run nopid 3 0 '')" ] && ok "no MainPID (unit not running) does nothing" || fail "acted without a MainPID"

# a real process in the state the 6T was in: its main thread ends with pthread_exit, another thread lives on
if command -v python3 >/dev/null && python3 -c 'import ctypes; ctypes.CDLL(None).pthread_exit' 2>/dev/null; then
	python3 -c '
import ctypes, threading, time
threading.Thread(target=time.sleep, args=(60,)).start()
ctypes.CDLL(None).pthread_exit(None)
' &
	standin=$!
	i=0
	while [ $i -lt 50 ] && ! grep -q '^State:.Z' /proc/$standin/status 2>/dev/null; do sleep 0.1; i=$((i + 1)); done
	tasks=$(ls /proc/$standin/task 2>/dev/null | wc -l)
	if grep -q '^State:.Z' /proc/$standin/status 2>/dev/null && [ "$tasks" -gt 1 ]; then
		ok "the stand-in's leader is a zombie with $tasks threads"
		echo $standin >"$t/pids.real"
		: >"$t/kills.real"
		env ATOLL_SYSTEMCTL="$t/bin/systemctl" ATOLL_SHELL_WATCH_INTERVAL=0.2 ATOLL_SHELL_WATCH_CHECKS=3 \
			STUB_PIDS="$t/pids.real" STUB_N="$t/n.real" STUB_KILLS="$t/kills.real" STUB_KILL_PID=$standin \
			"$watch" org.gnome.Shell@atoll.service 2>/dev/null
		wait $standin 2>/dev/null || true
		[ -s "$t/kills.real" ] && ! [ -e /proc/$standin ] &&
			ok "the real headless process is found in /proc and killed" ||
			fail "the real headless process was not killed"
		standin=
	else
		fail "the stand-in did not reach the headless state (state $(sed -n 's/^State:.//p' /proc/$standin/status 2>/dev/null), $tasks threads)"
	fi
else
	echo "  skip: no python3 with ctypes and pthread_exit for the real process"
fi

[ $FAILS = 0 ] || { echo "$FAILS failed"; exit 1; }
echo "all passed"
