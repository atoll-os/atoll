#!/bin/sh
# turns.sh: a phone's turns as the panel's transforms (shell-atoll/turns.js), on a panel that is portrait in its natural
# orientation and on one that is landscape (turns-test.js). gjs alone: no shell, no device, no bus.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
gjs -m "$here/turns-test.js" && echo "all ok"
