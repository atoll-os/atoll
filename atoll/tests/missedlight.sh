#!/bin/sh
# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: The Atoll authors
#
# missedlight.sh: shell-atoll/missedlight.js, when the notification light blinks (missedlight-test.js: gjs alone, with
# stand-ins for the shield, the message tray, the panel and the light, and Atoll's schema). Not checked here: feedbackd
# and a light.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
t=$(mktemp -d)
trap 'rm -rf "${t:?}"' EXIT
cp "$here/../schemas/org.gnome.shell.extensions.atoll.gschema.xml" "$t/"
cat > "$t/org.gnome.desktop.notifications.gschema.xml" <<'XML'
<schemalist><schema id="org.gnome.desktop.notifications" path="/org/gnome/desktop/notifications/">
  <key name="show-banners" type="b"><default>true</default></key>
</schema></schemalist>
XML
glib-compile-schemas --strict "$t"
GSETTINGS_SCHEMA_DIR="$t" GSETTINGS_BACKEND=memory gjs -m "$here/missedlight-test.js"
