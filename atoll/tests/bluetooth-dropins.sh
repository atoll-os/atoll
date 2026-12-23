#!/bin/sh
# Origin: VibeOS's session/tests/bluetooth-dropins.sh at 772f20d3 (https://github.com/pulpoff/vibeos), GPL-3.0-or-later.
# Changed: on the package atoll-phone, alone and beside vibeos-session's drop-ins; bluetoothd runs too.
#
# How BlueZ's daemons start with atoll-phone. First what the units say, on made-up systems with this machine's BlueZ:
# session/check-bluetooth.py passes with the package's drop-ins, alone, beside VibeOS's, and where VibeOS's say
# something weaker; it fails without them, with a later drop-in of /etc, and with a plugin's name misspelt, which the
# daemons skip without a word. Then what the daemons do: bluetoothd and obexd run with the drop-ins' own commands, on a
# bus of their own, and say which plugins they load. bluetoothd gets a socket that nobody answers for the kernel's
# Bluetooth. Not checked: a pairing.
#
# bluetooth-dropins.sh PHONE.deb
set -eu

FAILS=0
ok() { echo "  ok: $*"; }
fail() { echo "  FAIL: $*"; FAILS=$((FAILS + 1)); }

here=$(cd "$(dirname "$0")" && pwd)
session=$here/../../session
bd=/usr/libexec/bluetooth/bluetoothd
ob=/usr/libexec/bluetooth/obexd
t=$(mktemp -d)
trap 'rm -rf "${t:?}"' EXIT
dpkg-deb -x "$1" "$t/deb"
sys=usr/lib/systemd/system/bluetooth.service.d
usr=usr/lib/systemd/user/obex.service.d

# root NAME PART...: a system at $t/NAME with this machine's units and daemons, and the drop-ins of atoll and vibeos
root() {
	r=$t/$1
	shift
	mkdir -p "$r/$sys" "$r/$usr" "$r/usr/libexec/bluetooth" "$r/usr/share/dbus-1/services" \
		"$r/etc/systemd/system/bluetooth.service.d" "$r/etc/systemd/user/obex.service.d"
	cp /usr/lib/systemd/system/bluetooth.service "$r/usr/lib/systemd/system/"
	cp /usr/lib/systemd/user/obex.service "$r/usr/lib/systemd/user/"
	cp /usr/share/dbus-1/services/org.bluez.obex.service "$r/usr/share/dbus-1/services/"
	ln -s "$bd" "$r/usr/libexec/bluetooth/bluetoothd"
	ln -s "$ob" "$r/usr/libexec/bluetooth/obexd"
	for p in "$@"; do
		case $p in
		atoll) cp "$t/deb/$sys/"* "$r/$sys/"; cp "$t/deb/$usr/"* "$r/$usr/" ;;
		vibeos) cp "$session/systemd-system/bluetooth.service.d/"* "$r/$sys/"; cp "$session/systemd-user/obex.service.d/"* "$r/$usr/" ;;
		esac
	done
}
# expect NAME WANTED-RC WHAT
expect() {
	rc=0
	python3 -I "$session/check-bluetooth.py" "$t/$1" > "$t/$1.out" 2>&1 || rc=$?
	if [ "$rc" = "$2" ]; then ok "$3"; else fail "$3: check-bluetooth.py exit $rc, not $2"; sed 's/^/    /' "$t/$1.out"; fi
}

echo "what the units say"
root alone atoll
expect alone 0 "atoll-phone alone: nothing pairs by itself, Object Push the only server"
for p in autopair network; do
	if grep -q "^ok: $p off" "$t/alone.out"; then ok "$p is a plugin of this bluetoothd, and off"; else fail "$p not checked"; fi
done
root both atoll vibeos
expect both 0 "beside VibeOS's drop-ins"
for u in systemd/system/bluetooth.service systemd/user/obex.service; do
	l=$(systemd-analyze --root="$t/both" cat-config "$u" | awk '/^# \// { f = $2 } /^ExecStart=./ { l = f } END { print l }')
	case $l in *.service.d/60-atoll.conf) ok "$u: Atoll's counts" ;; *) fail "$u: $l counts" ;; esac
done
root weaker atoll vibeos
sed -i 's/ -P autopair,network//' "$t/weaker/$sys/50-vibeos.conf"
sed -i 's/ -p filesystem,bluetooth,opp//' "$t/weaker/$usr/50-vibeos.conf"
expect weaker 0 "beside VibeOS's, should they ever allow more"
root bare
expect bare 1 "BlueZ's own units are found to allow more"
root later atoll
printf '[Service]\nExecStart=\nExecStart=%s -E\n' "$bd" > "$t/later/etc/systemd/system/bluetooth.service.d/70-mine.conf"
expect later 1 "so is a later drop-in for bluetoothd"
root laterobex atoll
printf '[Service]\nExecStart=\nExecStart=%s\n' "$ob" > "$t/laterobex/etc/systemd/user/obex.service.d/70-mine.conf"
expect laterobex 1 "and for obexd"
root misspelt atoll
sed -i 's/-P autopair/-P autopiar/' "$t/misspelt/$sys/60-atoll.conf"
expect misspelt 1 "and a plugin's name misspelt"

echo "what the daemons load"
cat > "$t/mgmt.c" << 'C'
/* the kernel's Bluetooth sockets as ones that nobody answers: a container has none, and bluetoothd ends without */
#define _GNU_SOURCE
#include <dlfcn.h>
#include <sys/socket.h>
static int ours[1024];
int socket (int domain, int type, int protocol)
{
  int (*real) (int, int, int) = (int (*) (int, int, int)) dlsym (RTLD_NEXT, "socket");
  int s[2];
  if (domain != AF_BLUETOOTH)
    return real (domain, type, protocol);
  if (socketpair (AF_UNIX, SOCK_SEQPACKET | (type & SOCK_CLOEXEC), 0, s) < 0)
    return -1;
  if (s[0] < 1024)
    ours[s[0]] = 1;
  return s[0];
}
int bind (int fd, const struct sockaddr *a, socklen_t n)
{
  int (*real) (int, const struct sockaddr *, socklen_t) = (int (*) (int, const struct sockaddr *, socklen_t)) dlsym (RTLD_NEXT, "bind");
  return fd >= 0 && fd < 1024 && ours[fd] ? 0 : real (fd, a, n);
}
C
cc -shared -fPIC -o "$t/mgmt.so" "$t/mgmt.c" -ldl
mkdir -p "$t/home"
mkdir -m 700 "$t/run"
# daemon COMMAND...: what it says in three seconds; its system bus is the test's own
daemon() {
	# shellcheck disable=SC2016 # the inner shell expands $DBUS_SESSION_BUS_ADDRESS
	env -i PATH=/usr/bin:/bin HOME="$t/home" XDG_RUNTIME_DIR="$t/run" XDG_CACHE_HOME="$t/home/.cache" P="$preload" \
		dbus-run-session -- sh -c 'DBUS_SYSTEM_BUS_ADDRESS=$DBUS_SESSION_BUS_ADDRESS LD_PRELOAD=$P exec timeout 3 "$@" -n -d' sh "$@" 2>&1 || true
}
command_of() { sed -n 's/^ExecStart=\(..*\)$/\1/p' "$1" | tail -n 1; }
# shellcheck disable=SC2046 # the command's words, as systemd splits them (no quoting in it)
{
	preload=$t/mgmt.so
	daemon "$bd" > "$t/bluetoothd.all"
	daemon $(command_of "$t/deb/$sys/60-atoll.conf") > "$t/bluetoothd.ours"
	preload=
	daemon $(command_of "$t/deb/$usr/60-atoll.conf") > "$t/obexd.ours"
}
loads() { grep -qi "Loading $2 plugin" "$t/$1"; }
for p in autopair network; do
	if loads bluetoothd.all $p && ! loads bluetoothd.ours $p; then ok "bluetoothd loads $p by itself, and not as we start it"; else fail "bluetoothd and $p: $(grep -i "plugin\|$p" "$t/bluetoothd.ours" | tail -n 5)"; fi
done
if loads bluetoothd.ours policy; then ok "it still loads the others"; else fail "bluetoothd loads nothing: $(tail -n 5 "$t/bluetoothd.ours")"; fi
v=$(sed -n 's/.*Plugin \([a-z0-9_-]*\) loaded.*/\1/p' "$t/obexd.ours" | sort | tr '\n' ' ')
if [ "$v" = "bluetooth filesystem opp " ]; then ok "obexd loads: $v"; else fail "obexd loads: ${v:-nothing}, $(tail -n 5 "$t/obexd.ours")"; fi
[ "$FAILS" = 0 ] || { echo "$FAILS failed"; exit 1; }
