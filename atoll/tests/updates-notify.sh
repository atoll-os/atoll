#!/bin/sh
# updates-notify.sh: what atoll-updates-notify says and when, its notification on a bus of the test's own with
# stand-ins for the shell, pkexec and gnome-session (updates-bus.py), its German words, and the package's fixed parts:
# the polkit action, the timer that does not wake the phone, the units.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
src=$here/../updates
export PYTHONDONTWRITEBYTECODE=1
FAILS=0
ok() { echo "  ok: $*"; }
fail() { echo "  FAIL: $*"; FAILS=$((FAILS + 1)); }
t=$(mktemp -d)
pids=
trap 'kill $pids 2> /dev/null || true; rm -rf "$t"' EXIT

echo "what it says and when"
mkdir -p "$t/locale/de/LC_MESSAGES"
msgfmt --check -o "$t/locale/de/LC_MESSAGES/atoll.mo" "$here/../po/de.po"
python3 "$here/updates-notify-test.py" "$src/atoll-updates-notify" "$t/locale" || FAILS=$((FAILS + 1))

echo "the notification"
mkdir -p "$t/bin" "$t/state" "$t/services" "$t/home"
printf '#!/bin/sh\ne=$(cat %s/pkexec-exit)\necho "$*" >> %s/pkexec\nexit $e\n' "$t" "$t" > "$t/bin/pkexec"
chmod 755 "$t/bin/pkexec"; echo 0 > "$t/pkexec-exit"; : > "$t/pkexec"
printf '[D-BUS Service]\nName=org.atoll.SystemUpdate\nExec=/usr/bin/python3 %s %s --gapplication-service\n' \
	"$here/updates-run.py" "$src/atoll-updates-notify" > "$t/services/org.atoll.SystemUpdate.service"
cat > "$t/bus.conf" <<X
<!DOCTYPE busconfig PUBLIC "-//freedesktop//DTD D-Bus Bus Configuration 1.0//EN"
 "http://www.freedesktop.org/standards/dbus/1.0/busconfig.dtd">
<busconfig><type>session</type><listen>unix:path=$t/socket</listen><servicedir>$t/services</servicedir>
<policy context="default"><allow send_destination="*" eavesdrop="true"/><allow eavesdrop="true"/><allow own="*"/></policy>
</busconfig>
X
export DBUS_SESSION_BUS_ADDRESS="unix:path=$t/socket"
env PATH="$t/bin:$PATH" HOME="$t/home" XDG_STATE_HOME="$t/home/state" ATOLL_T_STATE="$t/state.json" ATOLL_T_PACKAGES="$t/status" LC_ALL=C.UTF-8 \
	dbus-daemon --config-file="$t/bus.conf" --nofork 2> "$t/dbus.log" & pids="$pids $!"
i=0; while [ ! -S "$t/socket" ] && [ $i -lt 100 ]; do sleep 0.1; i=$((i + 1)); done
python3 "$here/updates-bus.py" session "$t" & pids="$pids $!"
i=0; while [ ! -e "$t/ready" ] && [ $i -lt 100 ]; do sleep 0.1; i=$((i + 1)); done
: > "$t/notifications"; : > "$t/status"
do_() { gapplication action org.atoll.SystemUpdate "$1" || fail "the action $1 did not arrive"; }
# said N TEXT: the Nth line within five seconds is TEXT
said() {
	i=0; while [ "$(wc -l < "$t/notifications")" -lt "$1" ] && [ $i -lt 50 ]; do sleep 0.1; i=$((i + 1)); done
	l=$(sed -n "$1p" "$t/notifications")
	if [ "$l" = "$2" ]; then ok "$l"; else fail "'$l', not '$2'"; fi
}
boot=$(cat /proc/sys/kernel/random/boot_id)
echo '{"waiting": {"security": ["a"], "atoll": [], "debian": ["b", "c"]}, "tracker": true}' > "$t/state.json"
do_ changed
said 1 "org.atoll.SystemUpdate|System updates are ready|1 security update, 2 from Debian.|app.install"
do_ changed; sleep 0.5
[ "$(wc -l < "$t/notifications")" = 1 ] && ok "not said twice" || fail "said twice"
# a tap closes the message: without Software it comes back
gapplication launch org.atoll.SystemUpdate
said 2 "org.atoll.SystemUpdate|System updates are ready|1 security update, 2 from Debian.|app.install"
# another apt installed all three; until they are counted again nothing is said, then the message goes
echo '{"waiting": {"security": ["a"], "atoll": [], "debian": ["b", "c"]}, "tracker": true, "installed": 1}' > "$t/state.json"
gapplication launch org.atoll.SystemUpdate; sleep 0.5
[ "$(wc -l < "$t/notifications")" = 2 ] && ok "an old count is not said again by a tap" || fail "said: $(sed -n 3p "$t/notifications")"
echo '{"waiting": {"security": [], "atoll": [], "debian": []}, "tracker": true}' > "$t/state.json"; do_ changed
said 3 RemoveNotification
do_ install
i=0; while [ ! -s "$t/pkexec" ] && [ $i -lt 50 ]; do sleep 0.1; i=$((i + 1)); done
[ "$(cat "$t/pkexec")" = /usr/libexec/atoll-updates-start ] && ok "Install: pkexec $(cat "$t/pkexec")" || fail "pkexec $(cat "$t/pkexec")"
echo 126 > "$t/pkexec-exit"; do_ install
said 4 "org.atoll.SystemUpdate|The system update could not start||app.install"
echo "{\"last\": {\"time\": 1, \"result\": \"done\", \"count\": 3}, \"restart\": \"$boot\"}" > "$t/state.json"
do_ changed
said 5 "org.atoll.SystemUpdate|System updated|3 packages were updated. / Restart to use the new versions.|app.restart"
do_ restart
said 6 Reboot
# with Software a tap opens its updates, with the tap's token and nothing else of what came with it
echo > "$t/software"
i=0; while ! grep -q ready "$t/software" && [ $i -lt 50 ]; do sleep 0.1; i=$((i + 1)); done
gdbus call --session -d org.atoll.SystemUpdate -o /org/atoll/SystemUpdate -m org.freedesktop.Application.Activate \
	"{'activation-token': <'tap-1'>, 'other': <'x'>}" > /dev/null
said 7 "Software set-mode ['updates'] {'activation-token': 'tap-1'}"
sleep 0.5; [ "$(wc -l < "$t/notifications")" = 7 ] && ok "and the message is not said again" || fail "said: $(sed -n 8p "$t/notifications")"

echo "the package's fixed parts"
p=$src/org.atoll.system-update.policy
x() { xmllint --nonet --noent --xpath "string($1)" "$p" 2> /dev/null; }
for a in org.atoll.system-update=start org.atoll.system-update.look=look; do
	q="//action[@id='${a%=*}']"
	v="$(x "$q//allow_any") $(x "$q//allow_inactive") $(x "$q//allow_active") $(x "$q/annotate")"
	[ "$v" = "no no yes /usr/libexec/atoll-updates-${a#*=}" ] && ok "polkit, ${a%=*}: $v" || fail "polkit, ${a%=*}: $v"
done
[ "$(x 'count(//action)')" = 2 ] && ok "polkit: no other action" || fail "polkit: $(x 'count(//action)') actions"
grep -q '^WakeSystem=' "$src/atoll-updates-check.timer" && fail "the timer wakes the phone" || ok "the timer does not wake the phone"
grep -qx 'Persistent=true' "$src/atoll-updates-check.timer" && ok "a missed time is caught up with" || fail "the timer is not persistent"
desktop-file-validate "$src/org.atoll.SystemUpdate.desktop" && ok "the desktop file" || fail "the desktop file"
# systemd-analyze wants the programs to be there
mkdir "$t/units"; cp "$src"/*.service "$src"/*.timer "$src"/*.path "$t/units/"
rm "$t/units/org.atoll.SystemUpdate.service"
sed -i 's|^ExecStart=/usr/libexec/[a-z-]*|ExecStart=/bin/true|; s|^ExecStart=/usr/bin/gapplication|ExecStart=/bin/true|' "$t/units"/*.service
w=$(cd "$t/units" && systemd-analyze verify --man=no --recursive-errors=no ./atoll-updates-check.timer ./atoll-updates-check.service ./atoll-updates-look.service \
	./atoll-updates-count.path ./atoll-updates-count.service ./atoll-updates-install.service ./atoll-updates-repair.service 2>&1 | grep atoll-updates || true)
w="$w$(cd "$t/units" && systemd-analyze verify --user --man=no --recursive-errors=no ./atoll-updates-notify.path ./atoll-updates-notify.service 2>&1 |
	grep atoll-updates || true)"
[ -z "$w" ] && ok "systemd reads the units" || fail "systemd-analyze: $w"

[ $FAILS = 0 ] || { echo "$FAILS failed"; exit 1; }
echo "all passed"
