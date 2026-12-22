#!/bin/sh
# locksound.sh: shell-atoll/locksound.js (a sound as the screen locks and unlocks) on gjs alone, with stand-ins
# (locksound-test.js). Not checked here: the compositor's player playing it, and when it is heard on a phone.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
t=$(mktemp -d)
trap 'rm -rf "${t:?}"' EXIT
ATOLL_TEST_DATA="$t" gjs -m "$here/locksound-test.js"
