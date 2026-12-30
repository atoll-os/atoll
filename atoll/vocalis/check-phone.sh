#!/bin/sh
# check-phone.sh: what a phone needs to record with Vocalis, in a few seconds. Run it as the user, in a terminal or over
# ssh. It records nothing, plays nothing, starts no app and changes nothing; it prints no names of devices.
FAILS=0
ok() { echo "  ok: $*"; }
fail() { echo "  FAIL: $*"; FAILS=$((FAILS + 1)); }
check() { if eval "$2" > /dev/null 2>&1; then ok "$1"; else fail "$1"; fi; }
export DBUS_SESSION_BUS_ADDRESS="${DBUS_SESSION_BUS_ADDRESS:-unix:path=/run/user/$(id -u)/bus}"
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"

for p in vocalis gir1.2-priel-0; do
	v=$(dpkg-query -W -f '${Version}' $p 2> /dev/null) && ok "$p $v" || fail "$p is not installed"
done
check "Priel is 0.0.9 or newer" 'dpkg --compare-versions "$(dpkg-query -W -f "\${Version}" gir1.2-priel-0)" ge 0.0.9'
# id3tag (plugins-bad) is for MP3
for e in pulseaudio level encoding opus ogg vorbis flac lame id3tag; do check "GStreamer has its plugin $e" "ls /usr/lib/*/gstreamer-1.0/libgst$e.so"; done
# PipeWire's own tool first: a phone has it, pactl (pulseaudio-utils) it may not have. In PipeWire what an output plays
# is no node of its own, so the sources are microphones only
if nodes=$(pw-dump 2> /dev/null); then
	ok "there is a sound server, PipeWire"
	n=$(echo "$nodes" | grep -c '"media.class": "Audio/Source"')
elif pactl info > /dev/null 2>&1; then
	ok "there is a sound server"
	n=$(pactl list short sources 2> /dev/null | grep -vc '\.monitor')
else
	fail "no sound server answers pw-dump or pactl"
	n=0
fi
check "PulseAudio's socket, through which Vocalis records (pipewire-pulse)" '[ -S "$XDG_RUNTIME_DIR/pulse/native" ]'
[ "${n:-0}" -gt 0 ] && ok "$n microphones" || fail "no microphone"
name() { gdbus call --session -d org.freedesktop.DBus -o /org/freedesktop/DBus -m org.freedesktop.DBus.NameHasOwner "$1" | grep -q true; }
check "the session manager, which keeps the phone awake" 'name org.gnome.SessionManager'
check "GNOME Calls, whose calls pause a recording" 'name org.gnome.Calls'
check "the portal, which shares" 'gdbus introspect --session -d org.freedesktop.portal.Desktop -o /org/freedesktop/portal/desktop | grep -q org.freedesktop.portal.OpenURI'
free=$(df -Pm "$HOME" | awk 'NR == 2 { print $4 }')
[ "$free" -ge 50 ] && ok "$free MiB free (50 to begin a recording)" || fail "$free MiB free, a recording needs 50"
echo
[ "$FAILS" = 0 ] && echo "check-phone.sh: all there" || { echo "check-phone.sh: $FAILS missing"; exit 1; }
