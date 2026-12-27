#!/bin/sh
# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: The Atoll authors
#
# wakescreen.sh: shell-atoll/wakescreen.js, a notification that finds the panel turned off by the shell itself
# (wakescreen-test.js: gjs alone, with stand-ins for the shield, the panel, gsd-power and the clock). The part in a
# running shell is wakescreen-shell.sh. Not checked here: gsd-power itself, and a phone.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
gjs -m "$here/wakescreen-test.js"
