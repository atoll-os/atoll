#!/bin/sh
# updates.sh DEB: atoll-updates against real apt, dpkg and unattended-upgrades, with signed archives of the test's own on
# localhost. It installs packages into the system it runs on and takes its apt sources away, so it wants
# ATOLL_TEST_THROWAWAY=1 and root: a container.
#
# An ordinary update; one that would remove a package; a hold, a device package, another origin; a wrong signature and a
# changed package; the power gone while dpkg works, in both of its halves; low battery before and during; a call
# before and during; a metered network; a look a person asks for; somebody else's apt, at work and done; versions only
# in the lists; the setting. Stand-ins: NetworkManager, ModemManager and
# logind (updates-bus.py), the battery (files), systemctl. Not here: systemd running the units, polkit, a real suspend.
set -eu
[ "${ATOLL_TEST_THROWAWAY:-}" = 1 ] && [ "$(id -u)" = 0 ] || { echo "ATOLL_TEST_THROWAWAY=1 and root: this changes the system it runs on" >&2; exit 2; }
for c in gpg gpg-agent apt-ftparchive dbus-daemon pkill unattended-upgrade; do command -v $c > /dev/null || { echo "needs $c" >&2; exit 2; }; done
here=$(cd "$(dirname "$0")" && pwd)
deb=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")
FAILS=0
ok() { echo "  ok: $*"; }
fail() { echo "  FAIL: $*"; FAILS=$((FAILS + 1)); }
is() { if [ "$2" = "$3" ]; then ok "$1: ${3:-nothing}"; else fail "$1: '$2', not '$3'"; fi; }

t=$(mktemp -d)
chmod 755 "$t"
pids=
trap 'kill $pids 2> /dev/null || true; rm -rf "$t"' EXIT
export DEBIAN_FRONTEND=noninteractive GNUPGHOME="$t/gpg" LC_ALL=C.UTF-8
mkdir -m 700 "$GNUPGHOME"

# ---- the system: the package, and only the test's archives
dpkg -i "$deb" > "$t/install.log" 2>&1 || { cat "$t/install.log"; exit 1; }
rm -f /etc/apt/sources.list /etc/apt/sources.list.d/*
rm -f /etc/apt/apt.conf.d/docker-*	# a container's apt throws every downloaded package away after each step
rm -rf /var/lib/apt/lists/* /var/cache/apt/archives/*.deb
echo force-unsafe-io > /etc/dpkg/dpkg.cfg.d/test
mv /usr/bin/systemctl /usr/bin/systemctl.real
printf '#!/bin/sh\necho "$*" >> %s/systemctl\n' "$t" > /usr/bin/systemctl
chmod 755 /usr/bin/systemctl
: > "$t/systemctl"

# ---- packages and archives
# pkg ARCHIVE NAME VERSION [FIELD...] < files (a tree in $t/tree is taken in)
pkg() {
	a=$1 n=$2 v=$3; shift 3
	d=$t/build; rm -rf "$d"; mkdir -p "$d/DEBIAN" "$d/usr/share/$n" "$t/www/$a"
	echo "$v" > "$d/usr/share/$n/version"
	[ ! -d "$t/tree" ] || cp -r "$t/tree/." "$d/"
	{ printf 'Package: %s\nVersion: %s\nArchitecture: all\nMaintainer: t <t@example.org>\nDescription: t\n' "$n" "$v"
	  for f; do echo "$f"; done; } > "$d/DEBIAN/control"
	dpkg-deb -Znone --root-owner-group -b "$d" "$t/www/$a/${n}_${v}_all.deb" > /dev/null
	rm -rf "$t/tree"
}
key() { gpg --batch --quiet --passphrase '' --quick-generate-key "$1" ed25519 sign never 2> /dev/null; }
key good@example.org; key bad@example.org
gpg --export good@example.org > /usr/share/keyrings/test.gpg
# release ARCHIVE ORIGIN CODENAME [KEY]
stamp=0
release() {
	stamp=$((stamp + 1))
	(cd "$t/www/$1" && rm -f InRelease Release && apt-ftparchive packages . > Packages 2> /dev/null &&
		apt-ftparchive -o APT::FTPArchive::Release::Origin="$2" -o APT::FTPArchive::Release::Codename="$3" release . > "$t/Release" &&
		gpg --batch --yes --quiet -u "${4:-good@example.org}" --clearsign -o InRelease "$t/Release" &&
		# a second one in the same second is "not modified" for apt
		touch -d "@$(($(date +%s) + stamp))" InRelease Packages)
}
port=$((20000 + $$ % 20000))
source() { printf 'deb [signed-by=/usr/share/keyrings/test.gpg] http://localhost:%s/%s ./\n' $port "$1"; }
serve() { python3 -m http.server -b 127.0.0.1 -d "$t/www" $port >> "$t/requests" 2>&1 & http=$!; pids="$pids $http"; sleep 0.5; }

# the tracker's list: t-sec's and t-hold's holes are closed in 1.1, t-pinned's in 3.0
printf 'VERSION 1\nCVE-1,,a hole\n\nt-sec,0,S  F,1.1,\nt-hold,0,S  F,1.1,\nt-pinned,0,S  F,3.0,\nt-lib,0,S  F,0.9,\n\nt-sec,t-sec\n' |
	python3 -c 'import sys, zlib; sys.stdout.buffer.write(zlib.compress(sys.stdin.buffer.read()))' > "$t/fixes"

# installed now
base() {
	mkdir -p "$t/tree/etc" "$t/tree/DEBIAN"; echo 1 > "$t/tree/etc/t-conf"; echo /etc/t-conf > "$t/tree/DEBIAN/conffiles"
	pkg old t-conf 1.0
	for p in t-lib t-sec t-abi1 t-hold t-other t-pinned atoll-device-t atoll-kernel-t gnome-shell-extension-t; do pkg old $p 1.0; done
	pkg old t-app 1.0 'Depends: t-lib'
	pkg old t-gnome 1.0 'Depends: t-abi1'
	pkg old t-shell 1.0 'Depends: t-abi1'
}
base
dpkg -i "$t"/www/old/*.deb > /dev/null
apt-mark hold t-hold > /dev/null
echo mine > /etc/t-conf
printf 'Package: t-pinned\nPin: release o=Debian\nPin-Priority: -1\n' > /etc/apt/preferences.d/test
# as vibeos-builds.pref pins VibeOS's builds: the build of an archive that is no source of updates, pinned over Debian's
pkg vibeos t-gp 1.0+gp1; dpkg -i "$t/www/vibeos/t-gp_1.0+gp1_all.deb" > /dev/null
printf '\nPackage: t-gp\nPin: version /\\+gp[0-9]+$/\nPin-Priority: 1001\n' >> /etc/apt/preferences.d/test
# the archives: Debian's, Atoll's and somebody else's
mkdir -p "$t/tree/etc" "$t/tree/DEBIAN"; echo 2 > "$t/tree/etc/t-conf"; echo /etc/t-conf > "$t/tree/DEBIAN/conffiles"
pkg debian t-conf 1.1
pkg debian t-lib 1.1; pkg debian t-new 1.0; pkg debian t-app 1.1 'Depends: t-lib (>= 1.1), t-new'
pkg debian t-sec 1.1; pkg debian t-hold 1.1; pkg debian t-pinned 3.0
pkg debian t-abi2 2.0 'Conflicts: t-abi1' 'Replaces: t-abi1'; pkg debian t-gnome 2.0 'Depends: t-abi2'
pkg atoll gnome-shell-extension-t 1.1; pkg atoll atoll-device-t 1.1; pkg atoll atoll-kernel-t 1.1
pkg other t-other 1.1; pkg debian t-gp 1.2; pkg vibeos t-gp 1.0+gp2; pkg vibeos t-lib 9.9
release debian Debian sid; release atoll Atoll atoll; release other Somebody x; release vibeos VibeOS y
{ source debian; source atoll; source other; source vibeos; } > /etc/apt/sources.list

# ---- the phone
mkdir -p "$t/power/battery" "$t/power/usb" "$t/bus"
echo Battery > "$t/power/battery/type"; echo USB > "$t/power/usb/type"
battery() { echo "$1" > "$t/power/battery/capacity"; echo "$2" > "$t/power/usb/online"; echo Unknown > "$t/power/battery/status"; }
battery 80 0
echo 4 > "$t/bus/metered"
DBUS_SYSTEM_BUS_ADDRESS=unix:path=$t/bus/socket; export DBUS_SYSTEM_BUS_ADDRESS
dbus-daemon --session --nofork --address="$DBUS_SYSTEM_BUS_ADDRESS" 2> /dev/null & pids="$pids $!"
while [ ! -S "$t/bus/socket" ]; do sleep 0.1; done
python3 "$here/updates-bus.py" system "$t/bus" & pids="$pids $!"
while [ ! -e "$t/bus/ready" ]; do sleep 0.1; done
export ATOLL_T_POWER="$t/power" ATOLL_T_WATCH=1 ATOLL_T_FIXES="http://localhost:$port/fixes"
cp "$t/fixes" "$t/www/fixes"
serve

updates() { python3 "$here/updates-run.py" /usr/libexec/atoll-updates "$1" >> "$t/log" 2>&1 || fail "atoll-updates $1: exit $?"; }
due() { rm -f /var/lib/atoll-updates/state.json /var/lib/atoll-updates/fixes; }
state() { python3 -c 'import json, sys
v = json.load(open("/var/lib/atoll-updates/state.json"))
for k in sys.argv[1].split("."): v = v.get(k) if v else None
print(" ".join(sorted(v)) if isinstance(v, list) else v)' "$1"; }
v() { dpkg-query -W -f '${db:Status-Abbrev}${Version}' "$1" 2> /dev/null | sed 's/^ii *//'; }
sound() { if [ -z "$(dpkg --audit)" ] && [ -z "$(ls /var/lib/dpkg/updates)" ]; then ok "$1: dpkg has nothing left undone"; else fail "$1: $(dpkg --audit)"; fi; }

echo "the package's settings"
c=$(apt-config dump)
for k in Update-Package-Lists Unattended-Upgrade; do
	echo "$c" | grep -qx "APT::Periodic::$k \"0\";" && ok "apt's own timers: $k is off" || fail "APT::Periodic::$k: $(echo "$c" | grep "Periodic::$k")"
done
is "origins" "$(echo "$c" | sed -n 's/^Unattended-Upgrade::Origins-Pattern:: "\(.*\)";/\1/p' | tr '\n' ' ')" "origin=Atoll origin=Debian,codename=sid "

echo "a metered network"
echo 1 > "$t/bus/metered"
updates check
is "nothing was fetched" "$(grep -c GET "$t/requests" || true)" 0
is "the reason" "$(state problem)" metered
echo 3 > "$t/bus/metered"; updates check
is "nor on a guess" "$(grep -c GET "$t/requests" || true)" 0
echo 4 > "$t/bus/metered"

echo "an ordinary update"
updates check
is "security" "$(state waiting.security)" "t-sec"
is "Atoll" "$(state waiting.atoll)" "gnome-shell-extension-t"
is "Debian" "$(state waiting.debian)" "t-app t-conf t-lib"
is "held back" "$(state held)" "atoll-device-t atoll-kernel-t t-gnome"
is "nothing else is without its file" "$(state undownloaded)" ""
is "without its fix, by a hold and by a pin" "$(state unfixed)" "t-hold t-pinned"
is "the log names both with the version there is" "$(grep -o 'held or pinned.*' "$t/log" | tail -n 1)" \
	"held or pinned, with a newer version: t-gp 1.0+gp1 (Debian has 1.2), t-hold 1.0 (Debian has 1.1), t-pinned 1.0 (Debian has 3.0)"
is "nothing is installed yet" "$(v t-lib)" 1.0
is "Automatic=no starts nothing" "$(cat "$t/systemctl")" ""
n=$(grep -c GET "$t/requests"); updates check
is "not looked for again the same day" "$(grep -c GET "$t/requests")" "$n"
# no network: the server is gone, and the phone is on mobile data
kill $http; echo 1 > "$t/bus/metered"
updates install
is "result" "$(state last.result) $(state last.count)" "done 5"
is "versions" "$(v t-lib) $(v t-app) $(v t-new) $(v t-sec) $(v gnome-shell-extension-t) $(v t-conf)" "1.1 1.1 1.0 1.1 1.1 1.1"
is "a changed configuration file" "$(cat /etc/t-conf)" mine
is "held: a removal" "$(v t-gnome) $(v t-shell) $(v t-abi1) $(v t-abi2)" "1.0 1.0 1.0 "
is "a hold, a device package, a pin, another origin" "$(dpkg-query -W -f '${Version} ' t-hold atoll-device-t atoll-kernel-t t-pinned t-other)" "1.0 1.0 1.0 1.0 1.0 "
is "nothing of VibeOS's, and a build pinned over Debian's stays" "$(v t-gp) $(v t-lib)" "1.0+gp1 1.1"
is "nothing is waiting" "$(state waiting.security)$(state waiting.atoll)$(state waiting.debian)" ""
is "a restart is asked for (the extension)" "$(state restart)" "$(cat /proc/sys/kernel/random/boot_id)"
is "marked as before" "$(apt-mark showmanual t-lib t-new)" "t-lib"
is "no suspend and no shutdown meanwhile" "$(grep Atoll "$t/bus/inhibit")" "sleep:shutdown:handle-lid-switch Atoll Installing system updates block"
sleep 0.3; [ ! -e "$t/bus/held" ] && ok "and given back" || fail "the inhibitor is still held"
sound "after it"
echo 4 > "$t/bus/metered"; serve

echo "a wrong signature"
pkg debian t-lib 1.2; release debian Debian sid bad@example.org
due; updates check
is "not offered" "$(state waiting.debian)" ""
is "the reason" "$(state problem)" sources
pkg atoll gnome-shell-extension-t 1.2; release atoll Atoll atoll
due; updates check
is "the other archive's still come" "$(state waiting.atoll)" gnome-shell-extension-t
updates install
is "installed" "$(v t-lib) $(v gnome-shell-extension-t)" "1.1 1.2"

echo "a package that is not the one that was signed"
release debian Debian sid; sed -i 's/1[.]2$/6.6/' "$t/www/debian/t-lib_1.2_all.deb"
due; updates check
is "not offered" "$(state waiting.debian)" ""
is "nor called held back: its download failed" "$(state undownloaded)" "atoll-device-t atoll-kernel-t t-gnome t-lib"
updates install
is "installed" "$(v t-lib)" 1.1
rm "$t/www/debian/t-lib_1.2_all.deb"

# t-cut stops in its new postinst (unpacked, not configured), t-half in its old postrm (files half replaced)
echo "the power is gone while dpkg works"
wait_there='#!/bin/sh\n[ ! -e /run/t-wait ] || { touch /run/t-there; sleep 60; }\necho "$DPKG_MAINTSCRIPT_PACKAGE ${SYSTEMD_OFFLINE:-no}" >> /run/t-ran\n'
slow() { mkdir -p "$t/tree/DEBIAN"; printf "$wait_there" > "$t/tree/DEBIAN/$1"; chmod 755 "$t/tree/DEBIAN/$1"; }
slow postinst; pkg old2 t-cut 1.0
slow postrm; pkg old2 t-half 1.0
dpkg -i "$t"/www/old2/*.deb > /dev/null
cut() { # PACKAGE: installs what is waiting and kills everything as the package's script runs
	rm -f /run/t-there; touch /run/t-wait
	setsid python3 "$here/updates-run.py" /usr/libexec/atoll-updates install >> "$t/log" 2>&1 & g=$!
	i=0; while [ ! -e /run/t-there ] && [ $i -lt 200 ]; do sleep 0.1; i=$((i + 1)); done
	# dpkg runs in a session of its own (apt's pseudo terminal): by name, this system is the test's own
	kill -9 -$g; pkill -9 -x dpkg || true; pkill -9 -f unattended-upgrade || true; pkill -9 -f 't-|tmp.ci|sleep 60' || true
	wait $g 2> /dev/null || true
	rm -f /run/t-wait /run/t-ran
}
for p in t-cut t-half; do
	slow postinst; pkg debian $p 1.1; release debian Debian sid
	due; updates check
	is "$p is waiting" "$(state waiting.debian)" $p
	cut $p
	[ -n "$(dpkg --audit)" ] && ok "cut: $(dpkg-query -W -f '${Status}' $p)" || fail "$p: dpkg was not cut"
	is "the mark for the next start" "$(ls /var/lib/atoll-updates/running)" /var/lib/atoll-updates/running
	kill $http
	updates repair
	serve
	is "$p after the next start" "$(v $p)" 1.1
	sound "$p"
	is "result" "$(state last.result) $(state last.count) $(state installing)" "repaired 1 False"
	is "$p is not offered again" "$(state waiting.debian)" ""
	is "no service was started from the repair" "$(tail -n 1 /run/t-ran)" "$p 1"
	[ ! -e /var/lib/atoll-updates/running ] && ok "the mark is gone" || fail "the mark is still there"
done
# apt's cache file is current for apt while dpkg's status has its size and its second: 1.0 and 1.1 within one second
pkg old3 t-same 1.0; dpkg -i "$t/www/old3/t-same_1.0_all.deb" > /dev/null
pkg debian t-same 1.1; release debian Debian sid; due; updates check
is "t-same is waiting" "$(state waiting.debian)" t-same
then=$(stat -c '%Y %s' /var/lib/dpkg/status)
dpkg -i "$t/www/debian/t-same_1.1_all.deb" > /dev/null; touch -d "@${then% *}" /var/lib/dpkg/status
is "dpkg's status looks the same" "$(stat -c '%Y %s' /var/lib/dpkg/status)" "$then"
echo '{}' > /var/lib/atoll-updates/running; updates repair	# looks without "apt-get update", which makes the file new
is "t-same is not offered again" "$(state waiting.debian)" ""
# a cut between two packages: dpkg's journal is left, everything is installed
dpkg-query -s t-lib > /var/lib/dpkg/updates/0000; echo '{}' > /var/lib/atoll-updates/running
apt-get -qq check 2> /dev/null && fail "apt does not mind a journal: nothing to repair" || ok "apt refuses to work with the journal"
updates repair
sound "after the next start"
apt-get -qq check && ok "apt works again" || fail "apt still refuses"
is "still nothing removed" "$(v t-shell) $(v t-gnome)" "1.0 1.0"

echo "low battery"
slow postinst; pkg debian t-cut 1.2; slow postinst; pkg debian t-half 1.2; release debian Debian sid
due; updates check
battery 39 0; updates install
is "39 % and no charger" "$(state last.result) $(v t-cut) $(v t-half)" "battery 1.1 1.1"
battery 14 1; updates install
is "14 % on a charger" "$(state last.result) $(v t-cut) $(v t-half)" "battery 1.1 1.1"
begin() { # an installation, up to where a package's script waits; go_on lets it go on
	rm -f /run/t-there; touch /run/t-wait
	python3 "$here/updates-run.py" /usr/libexec/atoll-updates install >> "$t/log" 2>&1 & g=$!
	i=0; while [ ! -e /run/t-there ] && [ $i -lt 200 ]; do sleep 0.1; i=$((i + 1)); done
}
go_on() { sleep 2.5; rm /run/t-wait; pkill -f 'sleep 60'; wait $g || fail "exit $?"; }
battery 41 0; begin
[ -e "$t/bus/held" ] && ok "the inhibitor is held while it installs" || fail "no inhibitor while it installs"
is "somebody else sees it" "$(state installing)" True
battery 39 0; go_on
is "below 40 % on the way: the step is ended, no other begun" "$(state last.result) $(v t-cut) $(v t-half)" "battery 1.2 1.1"
sound "after the stop"
is "the rest is still waiting" "$(state waiting.debian)" t-half
battery 20 1; updates install
is "on a charger it goes on" "$(state last.result) $(v t-half)" "done 1.2"

echo "a call"
call() { echo "$1" > "$t/bus/call"; }	# ModemManager's state of it: 3 ringing-in, 4 active, 7 terminated
pkg old3 modemmanager 1.0; dpkg -i "$t/www/old3/modemmanager_1.0_all.deb" > /dev/null
# it comes after t-cut, which it needs; the real one's postinst restarts the service that carries the call
slow postinst; pkg debian t-cut 1.3
pkg debian modemmanager 1.1 'Depends: t-cut'
release debian Debian sid; due; updates check
call 4; i=0; while [ ! -e "$t/bus/modem" ] && [ $i -lt 50 ]; do sleep 0.1; i=$((i + 1)); done
updates install
is "does not begin during one" "$(state last.result) $(v t-cut) $(v modemmanager)" "call 1.2 1.0"
is "what was waiting still is" "$(state waiting.debian)" "modemmanager t-cut"
call 3; updates install
is "nor while it rings" "$(state last.result) $(v t-cut)" "call 1.2"
call 7; begin; call 4; go_on
is "one that comes meanwhile keeps ModemManager as it is" "$(state last.result) $(v t-cut) $(v modemmanager)" "call 1.3 1.0"
call 7; updates install
is "and after it that goes on" "$(state last.result) $(v modemmanager)" "done 1.1"
slow postinst; pkg debian t-cut 1.4; slow postinst; pkg debian t-half 1.3; release debian Debian sid; due; updates check
begin; call 4; go_on
is "with nothing of the modem's or the network's waiting it goes on" "$(state last.result) $(v t-cut) $(v t-half)" "done 1.4 1.3"
call 7

echo "somebody else's apt"
slow postinst; pkg debian t-cut 1.5; release debian Debian sid
due; updates check
python3 -c 'import fcntl, time; f = open("/var/lib/dpkg/lock-frontend", "a"); fcntl.lockf(f, fcntl.LOCK_EX); time.sleep(30)' & g=$!
sleep 0.5; updates install
is "is not disturbed" "$(state last.result) $(v t-cut)" "busy 1.4"
kill $g

echo "Automatic=yes"
sed -i 's/^Automatic=no$/Automatic=yes/' /etc/atoll/updates.conf
: > "$t/systemctl"; battery 80 0; updates check
is "not without a charger" "$(cat "$t/systemctl")" ""
battery 80 1; call 4; updates check
is "not during a call" "$(cat "$t/systemctl")" ""
call 7; updates check
is "on a charger" "$(cat "$t/systemctl")" "start --no-block atoll-updates-install.service"

echo "a hold after the download"
sed -i 's/^Automatic=yes$/Automatic=no/' /etc/atoll/updates.conf
apt-mark hold t-cut > /dev/null; updates install
is "is respected, and not offered" "$(v t-cut | sed 's/^hi *//') $(state waiting.debian)" "1.4 "

echo "installed by somebody else's apt or dpkg"
apt-mark unhold t-cut > /dev/null
pkg debian t-lib 1.3; release debian Debian sid; due; updates check
is "waiting" "$(state waiting.debian)" "t-cut t-lib"
n=$(grep -c GET "$t/requests")
python3 -c 'import fcntl, time; f = open("/var/lib/dpkg/lock-frontend", "a"); fcntl.lockf(f, fcntl.LOCK_EX); time.sleep(30)' & g=$!
sleep 0.5; DPKG_FRONTEND_LOCKED=1 dpkg -i "$t/www/debian/t-cut_1.5_all.deb" > /dev/null
python3 "$here/updates-run.py" /usr/libexec/atoll-updates count >> "$t/log" 2>&1 & c=$!
sleep 3
is "not counted while that apt is at work" "$(state waiting.debian)" "t-cut t-lib"
kill $g; wait $c || fail "atoll-updates count: exit $?"
is "counted at its end" "$(state waiting.debian)" t-lib
then=$(stat -c %Y.%i /var/lib/atoll-updates/state.json); updates count
is "nothing changed: nothing is written" "$(stat -c %Y.%i /var/lib/atoll-updates/state.json)" "$then"
dpkg -i "$t/www/debian/t-lib_1.3_all.deb" > /dev/null; updates check
is "the timer sees it, too" "$(state waiting.debian)" ""
is "without a network" "$(grep -c GET "$t/requests")" "$n"
rm /var/lib/atoll-updates/state.json; updates count
[ ! -e /var/lib/atoll-updates/state.json ] && ok "nothing to count before the first look" || fail "a state without a look"

echo "in the lists, but not downloaded"
due; updates check
is "nothing is" "$(state undownloaded)" ""
is "left out by unattended-upgrades" "$(state held)" "atoll-device-t atoll-kernel-t t-gnome"
pkg debian t-lib 1.4; pkg debian t-sec 1.2; pkg debian t-gnome 2.1 'Depends: t-abi2'; release debian Debian sid
apt-get -qq update; touch /var/lib/dpkg/status; updates count
is "somebody else's apt-get update holds nothing back" "$(state undownloaded)" "t-gnome t-lib t-sec"
is "what was left out in the same version is still held" "$(state held)" "atoll-device-t atoll-kernel-t"
is "nothing is waiting" "$(state waiting.security)$(state waiting.debian)" ""
updates install
is "an installation without them is no failure" "$(state last.result) $(state last.count) $(v t-lib)" "done 0 1.3"
is "and does not hold them back" "$(state undownloaded)" "t-gnome t-lib t-sec"
pkg debian t-half 1.4; release debian Debian sid; due; updates check
pkg debian t-lib 1.4.1; release debian Debian sid; apt-get -qq update; touch /var/lib/dpkg/status; updates count
is "some are here, one is not" "$(state waiting.debian)/$(state undownloaded)" "t-half t-sec/t-lib"
updates install
is "those are installed" "$(state last.result) $(v t-half) $(v t-sec) $(v t-lib)" "done 1.4 1.2 1.3"
pkg debian t-sec 1.3; pkg debian t-gnome 2.2 'Depends: t-abi2'; release debian Debian sid; apt-get -qq update; touch /var/lib/dpkg/status; updates count

echo "a person asks for a look"
echo 1 > "$t/bus/metered"; n=$(grep -c GET "$t/requests"); updates look
is "on a metered network: the reason, and nothing fetched" "$(state problem) $(grep -c GET "$t/requests")" "metered $n"
echo 4 > "$t/bus/metered"; updates check
is "the timer makes up for it the same day" "$(state problem) $(state waiting.debian)" "None t-lib t-sec"
is "the one unattended-upgrades leaves out is held again" "$(state undownloaded)/$(state held)" "/atoll-device-t atoll-kernel-t t-gnome"
pkg debian t-lib 1.5; release debian Debian sid; updates check
is "the timer alone: not the same day" "$(state undownloaded)$(state held)" "atoll-device-t atoll-kernel-t t-gnome"
updates look; dpkg-deb -f /var/cache/apt/archives/t-lib_1.5_all.deb Version > "$t/v" 2> /dev/null || true
is "asked: fetched the same day" "$(cat "$t/v")" 1.5
python3 -c 'import fcntl, time; f = open("/var/lib/dpkg/lock-frontend", "a"); fcntl.lockf(f, fcntl.LOCK_EX); time.sleep(30)' & g=$!
sleep 0.5; updates look
is "another apt is at work: said" "$(state problem)" busy
kill $g; updates check
is "and made up for" "$(state problem)" None
looks() { # a look that waits for an archive that does not answer
	kill -STOP $http
	python3 "$here/updates-run.py" /usr/libexec/atoll-updates look >> "$t/log" 2>&1 & g=$!
	i=0; while [ "$(state looking)" = None ] && [ $i -lt 50 ]; do sleep 0.1; i=$((i + 1)); done
	is "a look says that it is under way" "$(state looking)" "$(cat /proc/sys/kernel/random/boot_id)"
}
looks; kill -CONT $http; wait $g || fail "look: exit $?"
is "and that it is over" "$(state looking) $(state problem)" "None None"
looks; kill $g; wait $g && fail "a stop: exit 0" || ok "stopped"
is "stopped: over" "$(state looking)" None
is "what was known stays" "$(state waiting.debian)" "t-lib t-sec"
kill -CONT $http; looks; kill -9 $g; wait $g 2> /dev/null || true; pkill -x apt-get || true; kill -CONT $http; updates count
is "killed: the next run takes it back" "$(state looking)" None

echo "what pkexec runs"
: > "$t/systemctl"
/usr/libexec/atoll-updates-start t-lib 2> /dev/null && fail "takes an argument" || ok "refuses an argument"
is "and starts nothing then" "$(cat "$t/systemctl")" ""
/usr/libexec/atoll-updates-start; is "starts" "$(cat "$t/systemctl")" "start --no-block atoll-updates-install.service"
: > "$t/systemctl"
/usr/libexec/atoll-updates-look t-lib 2> /dev/null && fail "look: takes an argument" || ok "look: refuses an argument"
is "look: and starts nothing then" "$(cat "$t/systemctl")" ""
/usr/libexec/atoll-updates-look; is "look: starts" "$(cat "$t/systemctl")" "start --no-block atoll-updates-look.service"
for a in "install t-lib" "look t-lib" "-o" ""; do
	# shellcheck disable=SC2086
	/usr/libexec/atoll-updates $a 2> /dev/null && fail "atoll-updates takes '$a'" || ok "atoll-updates refuses '$a'"
done

[ $FAILS = 0 ] || { echo "$FAILS failed; the log:"; tail -n 150 "$t/log"; exit 1; }
echo "all passed"
