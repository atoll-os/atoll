#!/bin/sh
# screensaver-proxy.sh PKG.deb: GNOME's proxy for org.freedesktop.ScreenSaver runs in the atoll session although VibeOS's
# extension is installed, and stays off in VibeOS's. The package's drop-in after VibeOS's own (session/), the condition run
# against a stub systemctl. The real proxy, gnome-session and systemd: screensaver-proxy-session.sh.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
FAILS=0
ok() { echo "  ok: $*"; }
fail() { echo "  FAIL: $*"; FAILS=$((FAILS + 1)); }
t=$(mktemp -d)
trap 'rm -rf "${t:?}"' EXIT
dpkg-deb -x "$1" "$t"
u=org.gnome.SettingsDaemon.ScreensaverProxy.service.d
d=$t/usr/lib/systemd/user/$u
mkdir -p "$d"
cp "$here/../../session/systemd-user/$u/50-vibeos.conf" "$d/"

echo "org.freedesktop.ScreenSaver in the atoll session"
# as systemd reads them: by name, an empty value empties the list
n=$(for f in "$d"/*.conf; do cat "$f"; done | awk -F= '/^Condition/ { if ($2 == "") n = 0; else n++ } END { print n + 0 }')
if [ "$n" = 0 ]; then ok "VibeOS's condition is taken back"; else fail "$n conditions left: $(ls "$d" | tr '\n' ' ')"; fi
cond=$(cat "$d"/*.conf | sed -n "s/^ExecCondition=\/bin\/sh -c '\(.*\)'$/\1/p")
[ -n "$cond" ] || fail "no ExecCondition"
ext=$t/idleinhibit.js
case $cond in *" /usr/share/gnome-shell/extensions/shell@vibeos/idleinhibit.js "*) ok "it asks for the extension's file" ;; *) fail "it asks for another file" ;; esac
[ -f "$here/../../extension/idleinhibit.js" ] || fail "VibeOS's extension has no idleinhibit.js"
cond=$(printf '%s' "$cond" | sed "s,/usr/share/gnome-shell/extensions/shell@vibeos/idleinhibit.js,$ext,")
mkdir "$t/bin"
# runs UNIT: whether the proxy runs while UNIT is the one active
runs() {
	printf '#!/bin/sh\n[ "$*" = "--user -q is-active %s" ]\n' "$1" > "$t/bin/systemctl"
	chmod +x "$t/bin/systemctl"
	PATH="$t/bin" /bin/sh -c "$cond"
}
touch "$ext"
if runs org.gnome.Shell@atoll.service; then ok "the proxy runs in the atoll session"; else fail "the proxy is skipped in the atoll session"; fi
if runs org.gnome.Shell@vibeos.service; then fail "two answer in VibeOS's session"; else ok "VibeOS's session keeps its own"; fi
rm "$ext"
if runs none; then ok "without VibeOS's extension it always runs"; else fail "skipped without VibeOS's extension"; fi
[ "$FAILS" = 0 ] || { echo "$FAILS failed"; exit 1; }
