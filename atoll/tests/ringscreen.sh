#!/bin/sh
# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: The Atoll authors
#
# ringscreen.sh: shell-atoll/ringscreen.js with wakescreen.js, the screen stays on while the phone rings
# (ringscreen-test.js: gjs alone, with stand-ins for the shield, the panel, gsd-power and the clock). The part in a
# running shell is ringscreen-shell.sh. Not checked here: gsd-power itself, and a phone.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
gjs -m "$here/ringscreen-test.js"
