#!/bin/sh
# componentsync.sh: shell-atoll/componentsync.js against a ComponentManager whose updates race as GNOME Shell's do, and
# a keyring prompter turned off twice under a prompt (componentsync-test.js). gjs alone: no shell, no bus.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
gjs -m "$here/componentsync-test.js" && echo "all ok"
