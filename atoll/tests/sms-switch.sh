#!/bin/sh
# The app chosen for texts (the default for sms: links) is the one that reads the modem: VibeOS's SMS service runs only
# while VibeOS's Messages is chosen, and atoll-sms-app turns Curlew's SMS on or off with the choice, also when a third
# app is chosen or an app is removed. The choice is GLib's own (gio, with made-up desktop files, the session's defaults
# as atoll-hide-replaced-apps makes them, and mimeapps.list); systemctl, hostnamectl, mmcli and curlew are stubs. Not checked: a
# modem, a real daemon, that the path unit fires.
#
# sms-switch.sh [DIR|PKG.deb]  the files in DIR (session/ next to tests/ by default), or as the .deb installs them
#                              (unpacked with ar and tar, no dpkg needed)
# Needs gio (libglib2.0-bin) and update-desktop-database (desktop-file-utils).
set -eu
here=$(cd "$(dirname "$0")" && pwd)
FAILS=0
ok() { echo "  ok: $*"; }
fail() { echo "  FAIL: $*"; FAILS=$((FAILS + 1)); }
check() { if eval "$2"; then ok "$1"; else fail "$1"; fi; }
src=${1:-$here/../session}
t=$(mktemp -d)
trap 'rm -rf "$t"' EXIT
for x in gio update-desktop-database; do command -v $x > /dev/null || { echo "sms-switch.sh: needs $x" >&2; exit 2; }; done

case $src in
*.deb)
	src=$(cd "$(dirname "$src")" && pwd)/$(basename "$src")
	root=$t/root
	mkdir "$root"
	(cd "$root" && m=$(ar t "$src" | grep '^data\.tar') && case $m in
		*.xz) ar p "$src" "$m" | tar -xJ ;;
		*.zst) ar p "$src" "$m" | zstd -dc | tar -x ;;
		*) ar p "$src" "$m" | tar -x ;;
		esac)
	lib=$root/usr/libexec
	dropin=$root/usr/lib/systemd/user/vibeos-messaging-sms.service.d/50-atoll.conf
	units=$root/usr/lib/systemd/user
	for u in service path; do
		check "every session wants atoll-sms-app.$u" "[ -L '$units/graphical-session.target.wants/atoll-sms-app.$u' ]"
	done
	;;
*)
	lib=$src
	dropin=$src/messaging-sms.conf
	units=$src
	;;
esac
echo "texts ($src)"
check "the drop-in on vibeos-messaging-sms.service is there" "[ -f '$dropin' ]"
check "atoll-sms-app is there and can be run" "[ -x '$lib/atoll-sms-app' ]"
check "it runs before VibeOS's service" "grep -qx 'Before=vibeos-messaging-sms.service' '$units/atoll-sms-app.service'"
check "the path unit watches the person's choice and the session's defaults" \
	"grep -qx 'PathChanged=%E/mimeapps.list' '$units/atoll-sms-app.path' && grep -qx 'PathChanged=/usr/share/atoll/xdg/gnome-mimeapps.list' '$units/atoll-sms-app.path'"
[ $FAILS = 0 ] || { echo "$FAILS failed"; exit 1; }

# the stubs: $S/load is VibeOS's unit, $S/log what was called
S=$t/state B=$t/bin A=$t/usr/share/applications
export S
mkdir -p "$B" "$A"
cat > "$B/systemctl" <<'E'
#!/bin/sh
shift # --user
[ "$1" != --no-block ] || shift
case $1 in
show) if [ "$3" = FragmentPath ]; then cat "$S/fragment"; else cat "$S/load"; fi ;;
*)
	echo "$1 $2" >> "$S/log"
	[ "$1 $2" != "restart curlew-daemon.service" ] || [ ! -e "$S/broken" ] ;;
esac
E
cat > "$B/mmcli" <<'E'
#!/bin/sh
[ ! -e "$S/modem" ] || echo '    /org/freedesktop/ModemManager1/Modem/0 [made up]'
E
cat > "$B/hostnamectl" <<'E'
#!/bin/sh
cat "$S/chassis"
E
cat > "$B/curlew.real" <<'E'
#!/bin/sh
echo "curlew $*" >> "$S/log"
E
printf '#!/bin/sh\n' > "$B/vibeos-messaging"
cp "$B/vibeos-messaging" "$B/chatty"
chmod +x "$B"/*
app() { printf '[Desktop Entry]\nType=Application\nName=%s\nExec=%s %%u\nMimeType=%s\n' "$2" "$2" "$3" > "$A/$1.desktop"; }
# apps NAME...: these are installed
apps() {
	rm -f "$A"/* "$B/curlew"
	for a in "$@"; do case $a in
		vibeos) app vibeos.Messaging vibeos-messaging 'x-scheme-handler/sms;x-scheme-handler/smsto;' ;;
		curlew) app eu.jumplink.curlew curlew 'x-scheme-handler/sms;x-scheme-handler/smsto;'; cp "$B/curlew.real" "$B/curlew" ;;
		chatty) app sm.puri.Chatty chatty 'x-scheme-handler/sms;' ;;
	esac; done
	update-desktop-database "$A"
	ATOLL_APPS_TABLE=$here/../session/apps ATOLL_APPS_DIR=$A ATOLL_DATA_DIR=$t/atoll sh "$here/../session/atoll-hide-replaced-apps"
}
unset XDG_CONFIG_HOME XDG_STATE_HOME XDG_DATA_HOME
export HOME=$t/home XDG_CURRENT_DESKTOP=GNOME XDG_CONFIG_DIRS=$t/atoll/xdg:$t/etc/xdg XDG_DATA_DIRS=$t/atoll:$t/usr/share
# only these and the stubs for what is tested: an app installed on this computer is not seen, and never run
for x in sh gio sed grep cat mkdir; do ln -s "$(command -v $x)" "$B/$x"; done
stamp=$HOME/.local/state/atoll/sms-app
fresh() { rm -rf "$S" "$HOME"; mkdir -p "$S" "$HOME/.config" "$HOME/.local/share"; : > "$S/log"; echo loaded > "$S/load"; echo desktop > "$S/chassis"; echo /nonexistent/curlew-daemon.service > "$S/fragment"; apps "$@"; }
choose() { PATH=$B gio mime x-scheme-handler/sms "$1.desktop" > /dev/null; }
cond=$(sed -n "s/^ExecCondition=\/bin\/sh -c '\(.*\)'$/\1/p" "$dropin")
check "the drop-in has an ExecCondition" "[ -n \"\$cond\" ]"
vibeos() { PATH=$B sh -c "$cond" 2> /dev/null; }
runs() { if vibeos; then ok "VibeOS's service runs: $1"; else fail "VibeOS's service is skipped: $1"; fi; }
skipped() { if vibeos; then fail "VibeOS's service runs: $1"; else ok "VibeOS's service is skipped: $1"; fi; }
# acts: what atoll-sms-app calls, one line
acts() { : > "$S/log"; r=0; PATH=$B "$lib/atoll-sms-app" > "$t/out" 2>&1 || r=$?; tr '\n' , < "$S/log" > "$t/acts"; }
did() { if [ "$r" = 0 ] && [ "$(cat "$t/acts")" = "$2" ]; then ok "$1"; else fail "$1: exit $r, did: $(cat "$t/acts") $(cat "$t/out")"; fi; }
V=vibeos-messaging-sms.service D=curlew-daemon.service
TO_CURLEW="stop $V,curlew backends enable sms,enable $D,restart $D,"

echo "the choice:"
fresh vibeos curlew chatty
skipped "nothing chosen, Atoll's default is Curlew"
acts; did "Curlew's SMS on, its daemon enabled and started" "$TO_CURLEW"
acts; did "the next login changes nothing" ""
choose vibeos.Messaging
runs "VibeOS's Messages chosen, Curlew installed"
acts; did "Curlew's SMS off, then VibeOS's service started" "curlew backends disable sms,try-restart $D,start $V,"
choose sm.puri.Chatty
skipped "Chatty chosen"
acts; did "Chatty chosen: neither VibeOS's service nor Curlew reads" "stop $V,curlew backends disable sms,try-restart $D,"
choose eu.jumplink.curlew
skipped "Curlew chosen again"
acts; did "Curlew chosen again: its SMS on" "$TO_CURLEW"

echo "apps that come and go:"
apps vibeos chatty
runs "Curlew removed, though it was chosen"
acts; did "Curlew removed: its daemon stopped, VibeOS's service started" "stop $D,start $V,"
fresh vibeos
runs "Curlew never installed"
apps chatty
skipped "only Chatty is there"
echo "$0" > "$S/fragment"
acts; did "Curlew's package is not there, a daemon with a unit of the person's own is left alone" "stop $V,"
fresh
runs "no app for sms: links at all"
acts; did "no app for sms: links: nothing is done" ""

echo "limits:"
fresh curlew; echo not-found > "$S/load"
acts; did "a computer without a modem: nothing" ""
check "and it is not taken as done" "[ ! -e '$stamp' ]"
: > "$S/modem"
acts; did "a computer with a modem, without VibeOS's Messages: Curlew's SMS on" "$TO_CURLEW"
fresh curlew; echo not-found > "$S/load"; echo handset > "$S/chassis"
acts; did "a phone without VibeOS's Messages whose modem is not up yet: Curlew's SMS on" "$TO_CURLEW"
fresh vibeos curlew; : > "$S/broken"
acts; check "Curlew's daemon cannot start: a failure, tried again at the next login" "[ $r != 0 ] && [ ! -e '$stamp' ]"
[ $FAILS = 0 ] || { echo "$FAILS failed"; exit 1; }
echo "sms-switch: passed"
