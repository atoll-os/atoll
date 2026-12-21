#!/bin/sh
# extension-locale.sh DEB: gnome-shell-extension-atoll has the extension's translations in the extension's own locale/.
#
# GNOME Shell binds an extension's text domain to its locale/ folder, and without one to the shell's own LOCALEDIR. For
# the shell in /opt/gnome-mobile that is /opt/gnome-mobile/share/locale, so the catalogues in /usr/share/locale alone left
# the tiles English on a German phone (the 6T, 0.1.24). They stay there too: Debian's shell and the desktop entry use it.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
FAILS=0
ok() { echo "  ok: $*"; }
fail() { echo "  FAIL: $*"; FAILS=$((FAILS + 1)); }
t=$(mktemp -d)
trap 'rm -rf "$t"' EXIT
dpkg-deb -x "$1" "$t"
ext=$t/usr/share/gnome-shell/extensions/shell@atoll
for po in "$here"/../po/*.po; do
	l=$(basename "$po" .po)
	mo=$ext/locale/$l/LC_MESSAGES/atoll.mo
	if [ -f "$mo" ]; then ok "$l is in the extension"; else fail "no $l in the extension's locale/"; continue; fi
	cmp -s "$mo" "$t/usr/share/locale/$l/LC_MESSAGES/atoll.mo" && ok "$l is the same in /usr/share/locale" || fail "$l differs from /usr/share/locale"
done
[ $FAILS -eq 0 ] && echo "all ok" || echo "$FAILS failed"
exit $FAILS
