#!/bin/sh
# hotspot.sh: shell-atoll/hotspot.js, the Hotspot tile's logic and its menu's model (hotspot-test.js: gjs alone, with
# stand-ins for NetworkManager, the tile, Settings and the clock), and the QR code's pixels (hotspotqr.js). Not checked
# here: libnm in a running shell (hotspottoggle.js: the password, iw's station list, the menu's widgets),
# NetworkManager bringing an access point up, and the 6T's Wi-Fi chip doing it (a phone measurement).
set -eu
here=$(cd "$(dirname "$0")" && pwd)
out=$(gjs -m "$here/hotspot-test.js" 2>&1) || { echo "$out"; echo "failed"; exit 1; }
echo "$out"
# the test's password, set in its stand-in NetworkManager, is in no line the part logged
case $out in
	*hunter2-s3cret*) echo "the password is in the output"; echo "failed"; exit 1;;
esac
