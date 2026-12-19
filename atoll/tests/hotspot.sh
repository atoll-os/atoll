#!/bin/sh
# hotspot.sh: shell-atoll/hotspot.js, the Hotspot tile's logic (hotspot-test.js: gjs alone, with stand-ins for
# NetworkManager, the tile, Settings and the clock). Not checked here: libnm in a running shell (hotspottoggle.js),
# NetworkManager bringing an access point up, and the 6T's Wi-Fi chip doing it (a phone measurement).
set -eu
here=$(cd "$(dirname "$0")" && pwd)
out=$(gjs -m "$here/hotspot-test.js" 2>&1) || { echo "$out"; echo "failed"; exit 1; }
echo "$out"
