#!/bin/sh
# check-image.sh IMAGE [SESSION]: what Atoll's system image has beyond VibeOS's, read from the file system itself
# (mounted read-only; needs root, and asks sudo for it; a directory is taken as the mounted root, for the test of this
# script). SESSION: the default session, ATOLL_DEFAULT_SESSION or atoll.
#   - Atoll's packages (atoll-apps with Snapshot and Calendar, atoll-branding, atoll-os-release), VibeOS's session,
#     GNOME Software and its Flatpak plugin, GNOME Web and Firefox ESR installed; gnome-software-plugin-deb not
#   - atoll-mobile-shell at the VERSION atoll/mobile-shell/build.sh pins, owner of /opt/gnome-mobile and clean under
#     dpkg --verify; vibeos-mobile-shell gone (system.sh swaps them)
#   - gnome-clocks (Atoll's fork) clean under dpkg --verify, with its
#     autostart entry /etc/xdg/autostart/org.gnome.clocks.autostart.desktop
#   - gnome-control-center at the VERSION atoll/settings/build.sh builds (Atoll's fork of GNOME Settings), owner of
#     /usr/bin/gnome-control-center and org.gnome.Settings.desktop, clean under dpkg --verify; vibeos-settings at its
#     +atoll1 repack (no Conflicts with the fork), owner of /usr/bin/vibeos-settings
#   - the packages of system-packages.atoll at least at the version named there, those of archive-builds.atoll
#     (Atoll's builds of libcamera, ModemManager, NetworkManager and Calls) at that version or a newer build of Atoll's, and not held
#   - no WebKitGTK or mutter of VibeOS's (+neoN, +gpN): Debian's, which get the security fixes
#   - none of the packages of left-out.atoll (VibeOS's Vibe, Navi and Software), GNOME Maps installed
#   - none of the packages of debian-out.atoll (gnome-sushi, gnome-screenshot) and nothing of LibreOffice
#   - none of VibeOS's replaced apps (replaced.atoll); its Calendar (the reminders) and Messaging are there
#   - Plymouth's theme atoll chosen, /etc/os-release saying ID=atoll
#   - /var/lib/atoll/screen-lock/user says "first" (root's, 0644): the owner has no PIN of their own yet, so the
#     session asks for one before its lock screen takes the password the image carries
#   - atoll-password at the version atoll/debian/changelog names, owner of /usr/libexec/atoll-set-own-password,
#     clean under dpkg --verify, the helper root's and 0755 (what the first-PIN dialog needs)
#   - atoll-speech at the same version, owner of the D-Bus service org.atollos.Speech.Recognizer, clean under
#     dpkg --verify (the keyboard's microphone key asks that service)
#   - the session files of atoll and of VibeOS, and the user's default session as asked
#   - Atoll's apt source, and the Flathub and FlatPark remotes in the system installation (atoll-flatpak-defaults's
#     postinst adds them while the image is built)
set -eu
IMG=${1:?usage: check-image.sh IMAGE [SESSION]}
SESSION=${2:-${ATOLL_DEFAULT_SESSION:-atoll}}
here=$(cd "$(dirname "$0")" && pwd)
. "$here/own-build.sh"
PIN=$(sed -n 's/^VERSION=//p' "$here/../mobile-shell/build.sh")
[ -n "$PIN" ] || { echo "no VERSION in atoll/mobile-shell/build.sh" >&2; exit 1; }
SET=$(sed -n 's/^VERSION=//p' "$here/../settings/build.sh")
[ -n "$SET" ] || { echo "no VERSION in atoll/settings/build.sh" >&2; exit 1; }
# every image this script checks is built from the tree it runs in (image.yml, the release flow), so the changelog's
# top version is what is on it
PW=$(sed -n '1s/^atoll (\([^)]*\)) .*/\1/p' "$here/../debian/changelog")
[ -n "$PW" ] || { echo "no version in atoll/debian/changelog" >&2; exit 1; }
if [ -d "$IMG" ]; then
	M=$IMG
else
	[ "$(id -u)" = 0 ] || exec sudo -n sh "$0" "$IMG" "$SESSION"
	M=$(mktemp -d)
	trap 'umount "$M" 2>/dev/null || true; rmdir "$M"' EXIT
	mount -o loop,ro,noload "$IMG" "$M"
fi
FAILS=0
ok() { echo "  ok: $*"; }
fail() { echo "  FAIL: $*"; FAILS=$((FAILS + 1)); }
status() { dpkg-query --admindir="$M/var/lib/dpkg" -W -f '${db:Status-Abbrev}' "$1" 2>/dev/null || true; }

for p in atoll-session gnome-shell-extension-atoll atoll-flatpak-defaults atoll-archive-keyring atoll-apps atoll-branding \
	atoll-os-release vibeos-session gnome-snapshot gnome-calendar gnome-software gnome-software-plugin-flatpak \
	epiphany-browser firefox-esr gnome-maps; do
	if [ "$(status "$p")" = "ii " ]; then ok "$p installed ($(dpkg-query --admindir="$M/var/lib/dpkg" -W -f '${Version}' "$p"))"; else fail "$p is not installed"; fi
done
V=$(dpkg-query --admindir="$M/var/lib/dpkg" -W -f '${Version}' atoll-mobile-shell 2>/dev/null || true)
if [ "$(status atoll-mobile-shell)" = "ii " ] && [ "$V" = "$PIN" ]; then ok "atoll-mobile-shell $V (the version build.sh pins)"; else fail "atoll-mobile-shell is not installed at $PIN (found: ${V:-none})"; fi
while read -r k p min; do
	[ "$k" = pkg ] || continue
	v=$(dpkg-query --admindir="$M/var/lib/dpkg" -W -f '${Version}' "$p" 2>/dev/null || true)
	if [ "$(status "$p")" = "ii " ] && dpkg --compare-versions "$v" ge "$min"; then ok "$p $v (system-packages.atoll: $min or newer)"; else fail "$p is not installed at $min or newer (found: ${v:-none})"; fi
done < "$here/system-packages.atoll"
while read -r k p want; do
	[ "$k" = pkg ] || continue
	v=$(dpkg-query --admindir="$M/var/lib/dpkg" -W -f '${Version}' "$p" 2>/dev/null || true)
	st=$(status "$p")
	if [ "$st" = "ii " ] && own_build "$v" "$want"; then ok "$p $v (archive-builds.atoll: $want or newer), not held"; else fail "$p is not installed as Atoll's build $want or newer, or held (found: ${v:-none}, status '$st')"; fi
done < "$here/archive-builds.atoll"
vib=$(dpkg-query --admindir="$M/var/lib/dpkg" -W -f '${db:Status-Abbrev} ${Package} ${Version}\n' '*webkit*' '*javascriptcore*' '*mutter*' 2>/dev/null |
	awk '$1 ~ /^.i/ && $NF ~ /\+(neo|gp)[0-9]/ { printf "%s %s; ", $(NF - 1), $NF }')
if [ -z "$vib" ]; then ok "WebKitGTK and mutter are Debian's, no +neo or +gp build of VibeOS's"; else fail "VibeOS's builds are installed: $vib"; fi
for p in $(sed 's/#.*//' "$here/left-out.atoll"); do
	case "$(status "$p")" in ""|un*) ok "$p is not in the image" ;; *) fail "$p is in the image (left-out.atoll)" ;; esac
done
for p in $(sed 's/#.*//' "$here/debian-out.atoll"); do
	case "$(status "$p")" in ""|un*|rc*) ok "$p is not in the image" ;; *) fail "$p is in the image (debian-out.atoll)" ;; esac
done
lo=$(dpkg-query --admindir="$M/var/lib/dpkg" -W -f '${db:Status-Abbrev} ${Package}\n' 'libreoffice*' 'liblibreoffice*' 2>/dev/null | awk '$1 ~ /^.i/ { printf "%s ", $NF }')
if [ -z "$lo" ]; then ok "nothing of LibreOffice is in the image"; else fail "LibreOffice is in the image: $lo"; fi
for p in $(sed 's/#.*//' "$here/replaced.atoll"); do
	case "$(status "$p")" in ""|un*|rc*) ok "$p is not in the image" ;; *) fail "$p is in the image (replaced.atoll)" ;; esac
done
for p in vibeos-calendar vibeos-messaging; do
	if [ "$(status "$p")" = "ii " ]; then ok "$p is there"; else fail "$p is missing"; fi
done
if [ "$(status vibeos-mobile-shell)" = "ii " ]; then fail "vibeos-mobile-shell is still installed"; else ok "vibeos-mobile-shell is not installed"; fi
if [ "$(status gnome-software-plugin-deb)" = "ii " ]; then fail "gnome-software-plugin-deb is installed"; else ok "gnome-software-plugin-deb is not installed"; fi
o=$(dpkg-query --admindir="$M/var/lib/dpkg" -S /opt/gnome-mobile 2>/dev/null || true)
if [ "$o" = "atoll-mobile-shell: /opt/gnome-mobile" ]; then ok "/opt/gnome-mobile is atoll-mobile-shell's"; else fail "/opt/gnome-mobile is owned by \"$o\""; fi
v=$(dpkg --root="$M" --admindir="$M/var/lib/dpkg" --verify atoll-mobile-shell 2>&1 || true)
if [ -z "$v" ] && [ "$(status atoll-mobile-shell)" = "ii " ]; then ok "dpkg --verify atoll-mobile-shell is clean"; else fail "dpkg --verify atoll-mobile-shell: ${v:-package missing}"; fi
v=$(dpkg --root="$M" --admindir="$M/var/lib/dpkg" --verify gnome-clocks 2>&1 || true)
if [ -z "$v" ] && [ "$(status gnome-clocks)" = "ii " ]; then ok "dpkg --verify gnome-clocks is clean"; else fail "dpkg --verify gnome-clocks: ${v:-package missing}"; fi
V=$(dpkg-query --admindir="$M/var/lib/dpkg" -W -f '${Version}' gnome-control-center 2>/dev/null || true)
if [ "$(status gnome-control-center)" = "ii " ] && [ "$V" = "1:$SET" ]; then ok "gnome-control-center $V (the version settings/build.sh builds)"; else fail "gnome-control-center is not installed at 1:$SET (found: ${V:-none})"; fi
v=$(dpkg --root="$M" --admindir="$M/var/lib/dpkg" --verify gnome-control-center 2>&1 || true)
if [ -z "$v" ] && [ "$(status gnome-control-center)" = "ii " ]; then ok "dpkg --verify gnome-control-center is clean"; else fail "dpkg --verify gnome-control-center: ${v:-package missing}"; fi
for f in /usr/bin/gnome-control-center /usr/share/applications/org.gnome.Settings.desktop /usr/share/dbus-1/services/org.gnome.Settings.service; do
	o=$(dpkg-query --admindir="$M/var/lib/dpkg" -S "$f" 2>/dev/null || true)
	case $o in "gnome-control-center: $f"|"gnome-control-center-data: $f") ok "$f is GNOME Settings'" ;; *) fail "$f is owned by \"$o\"" ;; esac
done
V=$(dpkg-query --admindir="$M/var/lib/dpkg" -W -f '${Version}' vibeos-settings 2>/dev/null || true)
if [ "$(status vibeos-settings)" = "ii " ] && [ "$V" = "1:0.1.8+atoll1" ]; then ok "vibeos-settings $V (the repack)"; else fail "vibeos-settings is not the +atoll1 repack (found: ${V:-none})"; fi
o=$(dpkg-query --admindir="$M/var/lib/dpkg" -S /usr/bin/vibeos-settings 2>/dev/null || true)
if [ "$o" = "vibeos-settings: /usr/bin/vibeos-settings" ]; then ok "/usr/bin/vibeos-settings is vibeos-settings'"; else fail "/usr/bin/vibeos-settings is owned by \"$o\""; fi
if [ -f "$M/etc/xdg/autostart/org.gnome.clocks.autostart.desktop" ]; then ok "Clocks' autostart entry"; else fail "no /etc/xdg/autostart/org.gnome.clocks.autostart.desktop"; fi
if grep -qx 'Theme=atoll' "$M/etc/plymouth/plymouthd.conf" 2>/dev/null && [ -f "$M/usr/share/plymouth/themes/atoll/atoll.plymouth" ]; then ok "Plymouth theme atoll"; else fail "Plymouth's theme is not atoll"; fi
if grep -qx 'ID=atoll' "$M/usr/lib/os-release" 2>/dev/null && grep -qx 'ID=atoll' "$M/etc/os-release" 2>/dev/null; then ok "/etc/os-release: ID=atoll"; else fail "/etc/os-release does not say ID=atoll"; fi
if [ -f "$M/usr/share/wayland-sessions/atoll.desktop" ]; then ok "/usr/share/wayland-sessions/atoll.desktop"; else fail "no /usr/share/wayland-sessions/atoll.desktop"; fi
# atoll-session diverts vibeos-session's entry out of GDM's list and the session switch
if [ ! -e "$M/usr/share/wayland-sessions/vibeos.desktop" ] && [ -f "$M/usr/share/wayland-sessions/vibeos.desktop.atoll-hidden" ]; then
	ok "the VibeOS session is hidden (vibeos.desktop.atoll-hidden)"
else
	fail "the VibeOS session is not hidden: $(ls "$M/usr/share/wayland-sessions" | tr '\n' ' ')"
fi
if grep -qx "Session=$SESSION" "$M/var/lib/AccountsService/users/user" 2>/dev/null; then ok "the user's default session: $SESSION"; else fail "the user's default session is not $SESSION"; fi
F=$M/var/lib/atoll/screen-lock/user
if [ -f "$F" ] && [ "$(cat "$F")" = first ] && [ "$(stat -c '%a %u %g' "$F")" = "644 0 0" ]; then
	ok "the owner has no PIN of their own yet (/var/lib/atoll/screen-lock/user: first, root's, 0644)"
else
	fail "/var/lib/atoll/screen-lock/user is not root's \"first\" (found: $(cat "$F" 2>/dev/null || echo nothing), $(stat -c '%a %u %g' "$F" 2>/dev/null || true))"
fi
V=$(dpkg-query --admindir="$M/var/lib/dpkg" -W -f '${Version}' atoll-password 2>/dev/null || true)
if [ "$(status atoll-password)" = "ii " ] && [ "$V" = "$PW" ]; then ok "atoll-password $V (the version atoll/debian/changelog names)"; else fail "atoll-password is not installed at $PW (found: ${V:-none})"; fi
o=$(dpkg-query --admindir="$M/var/lib/dpkg" -S /usr/libexec/atoll-set-own-password 2>/dev/null || true)
if [ "$o" = "atoll-password: /usr/libexec/atoll-set-own-password" ]; then ok "/usr/libexec/atoll-set-own-password is atoll-password's"; else fail "/usr/libexec/atoll-set-own-password is owned by \"$o\""; fi
v=$(dpkg --root="$M" --admindir="$M/var/lib/dpkg" --verify atoll-password 2>&1 || true)
if [ -z "$v" ] && [ "$(status atoll-password)" = "ii " ]; then ok "dpkg --verify atoll-password is clean"; else fail "dpkg --verify atoll-password: ${v:-package missing}"; fi
h=$M/usr/libexec/atoll-set-own-password
if [ -x "$h" ] && [ "$(stat -c '%a %u %g' "$h")" = "755 0 0" ]; then ok "the helper at /usr/libexec/atoll-set-own-password, root's, 0755"; else fail "no executable /usr/libexec/atoll-set-own-password as root's 0755"; fi
V=$(dpkg-query --admindir="$M/var/lib/dpkg" -W -f '${Version}' atoll-speech 2>/dev/null || true)
if [ "$(status atoll-speech)" = "ii " ] && [ "$V" = "$PW" ]; then ok "atoll-speech $V (the version atoll/debian/changelog names)"; else fail "atoll-speech is not installed at $PW (found: ${V:-none})"; fi
o=$(dpkg-query --admindir="$M/var/lib/dpkg" -S /usr/share/dbus-1/services/org.atollos.Speech.Recognizer.service 2>/dev/null || true)
if [ "$o" = "atoll-speech: /usr/share/dbus-1/services/org.atollos.Speech.Recognizer.service" ]; then ok "org.atollos.Speech.Recognizer is atoll-speech's"; else fail "org.atollos.Speech.Recognizer.service is owned by \"$o\""; fi
v=$(dpkg --root="$M" --admindir="$M/var/lib/dpkg" --verify atoll-speech 2>&1 || true)
if [ -z "$v" ] && [ "$(status atoll-speech)" = "ii " ]; then ok "dpkg --verify atoll-speech is clean"; else fail "dpkg --verify atoll-speech: ${v:-package missing}"; fi
V=$(dpkg-query --admindir="$M/var/lib/dpkg" -W -f '${Version}' atoll-wakeup 2>/dev/null || true)
if [ "$(status atoll-wakeup)" = "ii " ] && [ "$V" = "$PW" ]; then ok "atoll-wakeup $V (the version atoll/debian/changelog names)"; else fail "atoll-wakeup is not installed at $PW (found: ${V:-none})"; fi
if [ -L "$M/etc/systemd/system/multi-user.target.wants/atoll-wakeup.service" ]; then ok "atoll-wakeup.service is on"; else fail "atoll-wakeup.service is not on: no alarm wakes the phone"; fi
V=$(dpkg-query --admindir="$M/var/lib/dpkg" -W -f '${Version}' atoll-location 2>/dev/null || true)
if [ "$(status atoll-location)" = "ii " ] && [ "$V" = "$PW" ]; then ok "atoll-location $V (the version atoll/debian/changelog names)"; else fail "atoll-location is not installed at $PW (found: ${V:-none})"; fi
V=$(dpkg-query --admindir="$M/var/lib/dpkg" -W -f '${Version}' atoll-phone 2>/dev/null || true)
if [ "$(status atoll-phone)" = "ii " ] && [ "$V" = "$PW" ]; then ok "atoll-phone $V (the version atoll/debian/changelog names)"; else fail "atoll-phone is not installed at $PW (found: ${V:-none})"; fi
V=$(dpkg-query --admindir="$M/var/lib/dpkg" -W -f '${Version}' atoll-updates 2>/dev/null || true)
if [ "$(status atoll-updates)" = "ii " ] && [ "$V" = "$PW" ]; then ok "atoll-updates $V (the version atoll/debian/changelog names)"; else fail "atoll-updates is not installed at $PW (found: ${V:-none})"; fi
if [ -L "$M/etc/systemd/system/timers.target.wants/atoll-updates-check.timer" ]; then ok "atoll-updates-check.timer is on"; else fail "atoll-updates-check.timer is not on: no system updates"; fi
if [ -L "$M/etc/systemd/system/paths.target.wants/atoll-updates-count.path" ]; then ok "atoll-updates-count.path is on"; else fail "atoll-updates-count.path is not on: installed updates stay announced"; fi
if grep -q '^URIs: ' "$M/etc/apt/sources.list.d/atoll.sources" 2>/dev/null; then ok "Atoll's apt source"; else fail "no /etc/apt/sources.list.d/atoll.sources"; fi
for r in flathub flatpark; do
	if grep -q "^\[remote \"$r\"\]" "$M/var/lib/flatpak/repo/config" 2>/dev/null; then ok "Flatpak remote $r"; else fail "no Flatpak remote $r in /var/lib/flatpak/repo/config"; fi
done
[ "$FAILS" = 0 ] || { echo "check-image: $FAILS failed" >&2; exit 1; }
echo "check-image: all ok"
