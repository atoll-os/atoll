#!/bin/sh
# chargesound.sh: shell-atoll/chargesound.js (the charger's sounds off with libcanberra's .disabled files) on gjs alone,
# with Atoll's schema (chargesound-test.js). Not checked here: gsd-power leaving the sound out as a charger is plugged in.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
t=$(mktemp -d)
trap 'rm -rf "${t:?}"' EXIT
mkdir "$t/schemas" "$t/data"
cp "$here/../schemas/org.gnome.shell.extensions.atoll.gschema.xml" "$t/schemas/"
cat > "$t/schemas/org.gnome.desktop.sound.gschema.xml" <<'XML'
<schemalist><schema id="org.gnome.desktop.sound" path="/org/gnome/desktop/sound/">
  <key name="theme-name" type="s"><default>'freedesktop'</default></key>
</schema></schemalist>
XML
glib-compile-schemas --strict "$t/schemas"
ATOLL_TEST_DATA="$t/data" GSETTINGS_SCHEMA_DIR="$t/schemas" GSETTINGS_BACKEND=memory GIO_USE_VFS=local \
	gjs -m "$here/chargesound-test.js"
