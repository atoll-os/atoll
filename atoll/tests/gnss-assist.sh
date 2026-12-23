#!/bin/sh
# gnss-assist.sh: atoll-gnss-assist (location/) on a bus of the test's own (gnss-assist-test.py: when it fetches the
# satellites' orbits, what it gives the modem, what it leaves alone).
# Not checked: Qualcomm's servers, a modem, a position.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
src=$here/../location
export PYTHONDONTWRITEBYTECODE=1
FAILS=0
t=$(mktemp -d)
bus=
trap 'kill $bus 2> /dev/null || true; rm -rf "$t"' EXIT
export TMPDIR="$t"

echo "the satellites' orbits"
cat > "$t/bus.conf" <<X
<!DOCTYPE busconfig PUBLIC "-//freedesktop//DTD D-Bus Bus Configuration 1.0//EN"
 "http://www.freedesktop.org/standards/dbus/1.0/busconfig.dtd">
<busconfig><type>system</type><listen>unix:path=$t/socket</listen>
<policy context="default"><allow send_destination="*"/><allow receive_sender="*"/><allow own="*"/></policy>
</busconfig>
X
dbus-daemon --config-file="$t/bus.conf" --nofork 2> "$t/dbus.log" & bus=$!
i=0; while [ ! -S "$t/socket" ] && [ $i -lt 100 ]; do sleep 0.1; i=$((i + 1)); done
DBUS_SYSTEM_BUS_ADDRESS="unix:path=$t/socket" python3 "$here/gnss-assist-test.py" "$src/atoll-gnss-assist" || FAILS=$((FAILS + 1))
[ "$FAILS" = 0 ] || { echo "$FAILS failed"; exit 1; }
