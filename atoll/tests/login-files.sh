#!/bin/sh
# What atoll-session brings for the login: GDM's drop-in with its two helpers, the service that brings logind's record
# up to date, and logind's setting for the power key. Alone and beside vibeos-session's files, which do the same work:
# then only Atoll's may act. The helpers themselves have tests of their own, which run here on the package's copies.
# gdm.service is a stand-in with Debian's ExecStartPre=. Not checked: GDM and logind running.
#
# login-files.sh SESSION.deb
set -eu

FAILS=0
ok() { echo "  ok: $*"; }
fail() { echo "  FAIL: $*"; FAILS=$((FAILS + 1)); }

here=$(cd "$(dirname "$0")" && pwd)
vibeos=$here/../../session
t=$(mktemp -d)
trap 'rm -rf "${t:?}"' EXIT
r=$t/root
sys=$r/usr/lib/systemd/system
dpkg-deb -x "$1" "$r"
dpkg-deb -e "$1" "$t/DEBIAN"

# values DIR/UNIT KEY: a unit's lines for KEY, with its drop-ins, in systemd's order; an empty one drops those before
values() {
	{ cat "$1"; for f in "$1".d/*.conf; do [ ! -e "$f" ] || cat "$f"; done; } |
		awk -v k="$2=" 'index($0, k) == 1 { v = substr($0, length(k) + 1); if (v == "") n = 0; else l[n++] = v }
			END { for (i = 0; i < n; i++) print l[i] }'
}
longpress() { systemd-analyze --root="$r" cat-config systemd/logind.conf | sed -n 's/^HandlePowerKeyLongPress=//p' | tail -n 1; }

# Debian's gdm.service (gdm3 51.2-1), as far as it matters, and the setting of Mobian's mobile-tweaks
printf '[Service]\nExecStartPre=/usr/share/gdm/generate-config\nExecStart=/usr/sbin/gdm3\n' > "$sys/gdm.service"
mkdir -p "$r/etc/systemd"
printf '[Login]\nHandlePowerKeyLongPress=poweroff\n' > "$r/usr/lib/systemd/logind.conf.d/mobile-tweaks.conf"

echo "atoll-session alone"
ours='-/usr/libexec/atoll-wait-session-end
-/usr/libexec/atoll-gdm-timed-login'
v=$(values "$sys/gdm.service" ExecStartPre)
if [ "$v" = "/usr/share/gdm/generate-config
$ours" ]; then ok "GDM starts with its own generate-config, then Atoll's two helpers"; else fail "GDM starts with: $v"; fi
for p in atoll-wait-session-end atoll-gdm-timed-login atoll-logind-user-refresh; do
	if [ -x "$r/usr/libexec/$p" ]; then ok "$p is in the package"; else fail "no program /usr/libexec/$p"; fi
done
u=$sys/atoll-logind-user-refresh.service
v="$(values "$u" ExecStart) $(values "$u" WantedBy)"
if [ "$v" = "/usr/libexec/atoll-logind-user-refresh graphical.target" ]; then ok "atoll-logind-user-refresh.service runs its program at boot"; else fail "atoll-logind-user-refresh.service: $v"; fi
if grep -q "deb-systemd-helper enable 'atoll-logind-user-refresh.service'" "$t/DEBIAN/postinst"; then ok "it is enabled at the installation"; else fail "the postinst does not enable it"; fi
if grep "deb-systemd-invoke" "$t/DEBIAN/postinst" | grep -q atoll-logind-user-refresh; then fail "the postinst starts it, and can wait 90 s"; else ok "and not started there"; fi
v=$(longpress)
if [ "$v" = ignore ]; then ok "logind leaves the held power key alone, also with mobile-tweaks"; else fail "the held power key: $v"; fi

echo "beside vibeos-session"
mkdir -p "$sys/gdm.service.d" "$r/usr/lib/systemd/logind.conf.d"
sed 's,/usr/local/,/usr/,' "$vibeos/systemd-system/gdm.service.d/50-vibeos.conf" > "$sys/gdm.service.d/50-vibeos.conf"
sed 's,/usr/local/,/usr/,' "$vibeos/vibeos-logind-user-refresh.service" > "$sys/vibeos-logind-user-refresh.service"
cp "$vibeos/logind.conf.d/"*.conf "$r/usr/lib/systemd/logind.conf.d/"
v=$(values "$sys/gdm.service" ExecStartPre)
if [ "$v" = "/usr/share/gdm/generate-config
-/usr/libexec/vibeos-wait-session-end
-/usr/libexec/vibeos-gdm-timed-login
$ours" ]; then ok "GDM's generate-config stays"; else fail "GDM starts with: $v"; fi

# VibeOS's two with gdm.service's environment, where they would have work: a daemon.conf with an automatic login (the
# script is told of it below, as a control), and a user manager with a session that ends
mkdir -p "$t/bin"
cat > "$t/bin/tool" << 'MOCK'
#!/bin/sh
echo "$0 $*" >> "${T:?}/calls"
MOCK
cat > "$t/bin/systemctl" << 'MOCK'
#!/bin/sh
echo "user@1000.service loaded active running"
MOCK
cat > "$t/bin/setpriv" << 'MOCK'
#!/bin/sh
echo "$0 $*" >> "${T:?}/calls"
MOCK
printf '#!/bin/sh\necho 1000\n' > "$t/bin/id"
chmod 755 "$t/bin/"*
printf '[daemon]\nAutomaticLoginEnable=true\nAutomaticLogin=user\n' > "$t/daemon.conf"
mkdir -p "$t/run/1000/systemd"
(cd "$t/run/1000/systemd" && python3 -I -c 'import socket; socket.socket(socket.AF_UNIX).bind("private")')
# calls SCRIPT VAR=VALUE...: what SCRIPT did with this environment
calls() {
	s=$1
	shift
	: > "$t/calls"
	env T="$t" PATH="$t/bin:$PATH" VIBEOS_GDM_RUNTIME_CONFIG="$t/bin/tool" "$@" sh "$vibeos/$s" > /dev/null 2>&1 || true
	grep -c . "$t/calls" || true
}
env=$(values "$sys/gdm.service" Environment)
if [ "$(calls vibeos-gdm-timed-login VIBEOS_GDM_CONF="$t/daemon.conf")" = 3 ] &&
	[ "$(calls vibeos-wait-session-end VIBEOS_RUNTIME_DIRS="$t/run")" -gt 0 ]; then
	ok "control: VibeOS's two helpers act here by themselves"; else fail "control: VibeOS's helpers do nothing here"; fi
# shellcheck disable=SC2086 # one word for each variable
for s in vibeos-gdm-timed-login vibeos-wait-session-end; do
	n=$(calls $s VIBEOS_GDM_CONF="$t/daemon.conf" VIBEOS_RUNTIME_DIRS="$t/run" $env)
	if [ "$n" = 0 ]; then ok "with gdm.service's environment $s does nothing"; else fail "$s acts beside Atoll's: $n calls"; fi
done
if printf '%s\n' "$env" | grep -q ATOLL_; then fail "the environment changes Atoll's helpers: $env"; else ok "Atoll's keep their own"; fi
v=$(values "$sys/vibeos-logind-user-refresh.service" ConditionPathExists)
if [ "$v" = '!/usr/libexec/atoll-logind-user-refresh' ]; then ok "vibeos-logind-user-refresh.service is skipped while Atoll's is there"; else fail "vibeos-logind-user-refresh.service has the condition: $v"; fi
v=$(longpress)
if [ "$v" = ignore ]; then ok "the held power key: as before"; else fail "the held power key: $v"; fi
if command -v systemd-analyze > /dev/null; then
	m=$(SYSTEMD_UNIT_PATH="$sys:/usr/lib/systemd/system" systemd-analyze --man=no verify "$sys/gdm.service" "$u" \
		"$sys/vibeos-logind-user-refresh.service" 2>&1 | grep -E '\.(conf|service):[0-9]+:' || true)
	if [ -z "$m" ]; then ok "systemd reads the units without a complaint"; else fail "$m"; fi
fi

echo "the helpers of the package"
for x in gdm-timed-login wait-session-end logind-user-refresh; do
	if out=$(sh "$here/$x.sh" "$r/usr/libexec" "$t" 2>&1); then ok "$x.sh"; else fail "$x.sh: $out"; fi
done
[ "$FAILS" = 0 ] || { echo "$FAILS failed"; exit 1; }
