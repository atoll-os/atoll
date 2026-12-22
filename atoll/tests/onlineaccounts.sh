#!/bin/sh
# onlineaccounts.sh: shell-atoll/onlineaccounts.js (GNOME Online Accounts looks again at the accounts that need
# attention, once, after the first unlock) on gjs, with a stand-in goa-daemon and lock screen on a bus of its own
# (onlineaccounts-test.js). The bus can activate the stand-in's name: the part must not. Not checked here: goa-daemon
# itself and its notification, and a phone.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
t=$(mktemp -d)
trap 'rm -rf "${t:?}"' EXIT
mkdir -p "$t/dbus-1/services"
cat > "$t/dbus-1/services/org.gnome.OnlineAccounts.service" <<S
[D-BUS Service]
Name=org.gnome.OnlineAccounts
Exec=/usr/bin/touch $t/activated
S
XDG_DATA_HOME="$t" XDG_DATA_DIRS="$t" XDG_RUNTIME_DIR="$t" GIO_USE_VFS=local ATOLL_TEST_ACTIVATED="$t/activated" \
    timeout 60 dbus-run-session -- gjs -m "$here/onlineaccounts-test.js"
