#!/bin/sh
# shell-watchdog.sh [DIR|PKG.deb]: the watchdog of the atoll session's GNOME Shell (55-watchdog.conf) and
# atoll-shell-watchdog, which leaves the third shell in ten minutes unwatched. DIR is session/ by default; a .deb is
# tested as it installs them. The shell's own side is shell-watchdog-shell.sh.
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
	mkdir "$t/root"
	(cd "$t/root" && m=$(ar t "$src" | grep '^data\.tar') && case $m in
		*.xz) ar p "$src" "$m" | tar -xJ ;;
		*.zst) ar p "$src" "$m" | zstd -dc | tar -x ;;
		*) ar p "$src" "$m" | tar -x ;;
		esac)
	helper=$t/root/usr/libexec/atoll-shell-watchdog
	conf=$t/root/usr/lib/systemd/user/org.gnome.Shell@atoll.service.d/55-watchdog.conf
	;;
*)
	helper=$src/atoll-shell-watchdog
	conf=$src/55-watchdog.conf
	;;
esac
echo "shell watchdog ($src)"

[ -x "$helper" ] && ok "atoll-shell-watchdog is there, executable" || { fail "no executable atoll-shell-watchdog"; exit 1; }
has() { grep -qxF "$1" "$conf" 2>/dev/null && ok "the drop-in has $1" || fail "the drop-in lacks $1"; }
has "Environment=GNOME_SHELL_WATCHDOG_SEC=60 GNOME_SHELL_WATCHDOG_CALL_SEC=15"
has "EnvironmentFile=-%t/atoll-shell-watchdog.env"
has "ExecStartPre=-/usr/libexec/atoll-shell-watchdog before"
has "ExecStopPost=-/usr/libexec/atoll-shell-watchdog after"
has "WatchdogSignal=SIGKILL"
grep -q '^WatchdogSec=' "$conf" && fail "WatchdogSec= would end a shell that sends no signs of life" ||
	ok "no WatchdogSec=: a shell that sends no signs of life is left alone"

# at BOOT SECONDS before|after [RESULT]: the helper at that uptime
echo boot-1 > "$t/boot-1"
echo boot-2 > "$t/boot-2"
at() {
	echo "$2.50 1.00" > "$t/uptime"
	SERVICE_RESULT=${4:-} ATOLL_WATCHDOG_STATE="$t/state/times" ATOLL_WATCHDOG_ENV="$t/env" ATOLL_UPTIME="$t/uptime" \
		ATOLL_BOOT_ID="$t/$1" ATOLL_VIRT="${virt:-none}" "$helper" "$3" 2>> "$t/log" || fail "$3 at $2 s: exit $?"
}
# starts BOOT SECONDS EXPECTED WHAT: what the next shell gets
starts() {
	at "$1" "$2" before
	got=$(cat "$t/env" 2>/dev/null || true)
	[ "$got" = "$3" ] && ok "$4" || fail "$4: got '$got'"
}
starts boot-1 50 "" "the first shell is watched"
at boot-1 60 after success
at boot-1 70 after exit-code
at boot-1 80 after signal
[ ! -e "$t/state/times" ] && ok "a normal end and a crash do not count" || fail "counted: $(cat "$t/state/times")"
at boot-1 100 after watchdog
starts boot-1 105 "" "after one hang the next shell is watched"
at boot-1 300 after watchdog
starts boot-1 310 GNOME_SHELL_WATCHDOG_DELAY_SEC=390 "after two in ten minutes it is not, until the first is ten minutes ago"
at boot-1 400 after success
starts boot-1 410 GNOME_SHELL_WATCHDOG_DELAY_SEC=290 "nor the one after a logout"
starts boot-1 700 "" "ten minutes after the first, it is watched again"
at boot-1 710 after watchdog
starts boot-1 720 GNOME_SHELL_WATCHDOG_DELAY_SEC=180 "the second and a third within ten minutes count"
starts boot-2 720 "" "a new boot starts at nought"
printf 'rubbish\nboot-2 x\nboot-2 99999\n' > "$t/state/times"
starts boot-2 730 "" "a damaged file does no harm"
virt=qemu
starts boot-2 740 GNOME_SHELL_WATCHDOG_SEC=0 "an emulated machine: not watched"
virt=kvm
starts boot-2 750 "" "a virtual machine with KVM: watched"
grep -q 'is not watched for 390 s' "$t/log" && ok "the journal says so" || fail "nothing in the journal"

[ $FAILS = 0 ] || { echo "$FAILS failed"; exit 1; }
echo "all passed"
