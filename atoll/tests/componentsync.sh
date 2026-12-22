#!/bin/sh
# componentsync.sh: shell-atoll/componentsync.js against a ComponentManager whose updates race as GNOME Shell's do,
# with a keyring prompter turned off twice under a prompt or an update already under way when the sync starts, in every
# order (componentsync-test.js). gjs alone: no shell, no bus. A round that never ends would hang the shell; the timeout
# fails it here.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
timeout 60 gjs -m "$here/componentsync-test.js" && echo "all ok"
