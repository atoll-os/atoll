#!/bin/sh
# language.sh: shell-atoll/language.js against stand-ins of the shell's environment, its polkit agent and the session
# bus's vibeos.Locale.Changed (language-test.js). gjs alone: no shell, no bus.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
timeout 60 gjs -m "$here/language-test.js" && echo "all ok"
