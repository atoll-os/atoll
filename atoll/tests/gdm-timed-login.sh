#!/bin/sh
# Origin: VibeOS's session/tests/gdm-timed-login.sh at 772f20d3 (https://github.com/pulpoff/vibeos), GPL-3.0-or-later.
# Changed: the names; the chassis.
#
# atoll-gdm-timed-login against daemon.conf files and a stand-in for gdm-runtime-config: the image's daemon.conf (the
# automatic login for "user", Debian's commented-out examples) gets the timed login for that user with a 1 s delay;
# Debian's own daemon.conf (no automatic login), an automatic login turned off, one without a user, one in another
# group, a daemon.conf that sets the timed login itself, and no daemon.conf at all get nothing; and the runtime
# configuration is only ever written through GDM's tool.
# $1: the directory with the helper (atoll/session, or usr/libexec of the package), $2: the build directory (absolute), where the test makes its own
# directory. Every path the test writes or removes is under that directory, and nothing runs without it (the rule
# since 11-30, see wait-session-end.sh).
set -eu
src=${1:?source directory}
build=${2:?build directory}
case $build in /?*) [ -d "$build" ] || { echo "gdm-timed-login: no build directory $build" >&2; exit 1; } ;;
*) echo "gdm-timed-login: the build directory must be absolute" >&2; exit 1 ;;
esac
t=$(mktemp -d "$build/gdm-timed-login.XXXXXX")
case $t in "$build"/gdm-timed-login.??????) ;; *) echo "gdm-timed-login: no directory of its own ($t)" >&2; exit 1 ;; esac
[ -d "$t" ] && [ -O "$t" ] && [ -z "$(ls -A -- "$t")" ] || { echo "gdm-timed-login: $t is not new" >&2; exit 1; }
trap 'rm -rf -- "${t:?}"' EXIT
mkdir -- "${t:?}/bin"
# gdm-runtime-config: each "set GROUP KEY VALUE" one line in $T/calls
cat > "${t:?}/bin/gdm-runtime-config" << 'MOCK'
#!/bin/sh
[ "$#" -eq 4 ] && [ "$1" = set ] || { echo "gdm-runtime-config: usage" >&2; exit 64; }
echo "$2 $3 $4" >> "${T:?}/calls"
MOCK
# hostnamectl chassis: what $T/chassis says
cat > "${t:?}/bin/hostnamectl" << 'MOCK'
#!/bin/sh
[ "$1" = chassis ] && cat "${T:?}/chassis" 2> /dev/null
MOCK
chmod 755 "${t:?}/bin/gdm-runtime-config" "${t:?}/bin/hostnamectl"

fails=0
# NAME EXPECTED: runs the helper on $T/daemon.conf (if it is there), compares the calls it made with EXPECTED
check() {
	rm -f -- "${t:?}/calls"
	: > "${t:?}/calls"
	if ! out=$(T=$t PATH="${t:?}/bin:$PATH" ATOLL_MACHINE_INFO="${t:?}/machine-info" ATOLL_GDM_CONF="${t:?}/daemon.conf" ATOLL_GDM_RUNTIME_CONFIG="${t:?}/bin/gdm-runtime-config" \
		sh "$src/atoll-gdm-timed-login" 2>&1); then
		echo "FAIL $1: exit status not 0 ($out)"
		fails=$((fails + 1))
		return
	fi
	got=$(cat "${t:?}/calls")
	if [ "$got" = "$2" ]; then
		echo "ok   $1: $out"
	else
		printf 'FAIL %s: calls\n%s\nexpected\n%s\n' "$1" "$got" "$2"
		fails=$((fails + 1))
	fi
}
timed='daemon TimedLoginEnable true
daemon TimedLogin user
daemon TimedLoginDelay 1'

# Debian's daemon.conf as gdm3 ships it, and as image/build-base.sh leaves it
debian='# GDM configuration storage
#
# See /usr/share/gdm/gdm.schemas for a list of available options.

[daemon]

# Enabling automatic login
#  AutomaticLoginEnable = true
#  AutomaticLogin = user1

# Enabling timed login
#  TimedLoginEnable = true
#  TimedLogin = user1
#  TimedLoginDelay = 10

[security]

[debug]
# Uncomment the line below to turn on debugging
# More verbose logs
# Additionally lets the X server dump core if it crashes
#Enable=true
'
image=$(printf '%s' "$debian" | sed 's/^#  AutomaticLoginEnable = true$/AutomaticLoginEnable = true/; s/^#  AutomaticLogin = user1$/AutomaticLogin = user/')

printf '%s' "$image" > "${t:?}/daemon.conf"
check image "$timed"
printf '%s' "$debian" > "${t:?}/daemon.conf"
check debian ""
printf '%s' "$image" | sed 's/^AutomaticLoginEnable = true$/AutomaticLoginEnable = false/' > "${t:?}/daemon.conf"
check autologin-off ""
printf '%s' "$image" | sed 's/^AutomaticLoginEnable = true$/AutomaticLoginEnable=1/; s/^AutomaticLogin = user$/AutomaticLogin=owner/' \
	> "${t:?}/daemon.conf"
check other-user-no-spaces "$(echo "$timed" | sed 's/TimedLogin user/TimedLogin owner/')"
printf '%s' "$image" | sed '/^AutomaticLogin = user$/d' > "${t:?}/daemon.conf"
check no-user ""
printf '%s' "$image" | sed 's/^#  TimedLoginEnable = true$/TimedLoginEnable = false/' > "${t:?}/daemon.conf"
check timed-login-set ""
printf '[security]\nAutomaticLoginEnable = true\nAutomaticLogin = user\n[daemon]\n' > "${t:?}/daemon.conf"
check other-group ""
rm -f -- "${t:?}/daemon.conf"
check no-daemon-conf ""

# a computer: who logs out there wants the login screen
printf '%s' "$image" > "${t:?}/daemon.conf"
echo laptop > "${t:?}/chassis"
check laptop ""
echo handset > "${t:?}/chassis"
check handset "$timed"
printf 'PRETTY_HOSTNAME=x\nCHASSIS="desktop"\n' > "${t:?}/machine-info"
check desktop-in-machine-info ""
printf 'CHASSIS=handset\n' > "${t:?}/machine-info"
echo desktop > "${t:?}/chassis"
check handset-in-machine-info "$timed"

if [ "$fails" -ne 0 ]; then
	echo "gdm-timed-login: $fails FAILED"
	exit 1
fi
echo "gdm-timed-login: ALL PASSED"
