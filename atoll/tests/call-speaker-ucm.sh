#!/bin/sh
# fajita-VoiceCall.conf: the OnePlus 6T's Voice Call verb has the loudspeaker as well as the earpiece, both on one PCM
# (so callaudiod, which switches the sink's port, can move a call between them), and the call's voice goes to the
# device in use only. alsaucm reads the file through a configuration for no sound card (conf.virt.d), as the dialer's
# tests do; the routes are read from the file itself.
#
# call-speaker-ucm.sh [DIR|PKG.deb]  the file in DIR (system/ next to tests/ by default), or as atoll-session installs
#                                    it, with the package's diversion of alsa-ucm-conf's file (ar and tar, no dpkg)
set -eu

here=$(cd "$(dirname "$0")" && pwd)
FAILS=0
ok() { echo "  ok: $*"; }
fail() { echo "  FAIL: $*"; FAILS=$((FAILS + 1)); }

src=${1:-$here/../system}
UCM=usr/share/alsa/ucm2/OnePlus/fajita/VoiceCall.conf

t=$(mktemp -d)
trap 'rm -rf "$t"' EXIT
mkdir -p "$t/root" "$t/control"

unpack() { # unpack DEB MEMBER-PREFIX DIR
	m=$(ar t "$1" | grep "^$2\.tar")
	(cd "$3" && case $m in
		*.xz) ar p "$1" "$m" | tar -xJ ;;
		*.zst) ar p "$1" "$m" | zstd -dc | tar -x ;;
		*) ar p "$1" "$m" | tar -x ;;
		esac)
}

echo "the 6T's Voice Call verb with the loudspeaker (UCM)"
case $src in
*.deb)
	src=$(cd "$(dirname "$src")" && pwd)/$(basename "$src")
	unpack "$src" data "$t/root"
	unpack "$src" control "$t/control"
	for s in preinst:add postrm:remove; do
		f=$t/control/${s%%:*}
		tr -d '\\' < "$f" 2>/dev/null | tr '\n' ' ' | grep -Eq "dpkg-divert --package atoll-session --${s#*:} --rename[[:space:]]+--divert /$UCM\.alsa-ucm-conf /$UCM( |$)" &&
			ok "${s%%:*} ${s#*:}s the diversion of alsa-ucm-conf's file" || fail "${s%%:*} does not ${s#*:} the diversion"
	done
	;;
*)
	install -D -m 644 "$src/fajita-VoiceCall.conf" "$t/root/$UCM"
	;;
esac

conf=$t/root/$UCM
[ -f "$conf" ] && ok "installed as alsa-ucm-conf's fajita/VoiceCall.conf" || { fail "not installed: /$UCM"; exit 1; }

# section NAME: the lines of SectionDevice."NAME" (or of SectionVerb for "verb")
section() {
	case $1 in
	verb) awk '/^SectionVerb/ { f = 1 } f { print } f && /^}/ { exit }' "$conf" ;;
	*) awk -v n="SectionDevice.\"$1\"" 'index($0, n) == 1 { f = 1 } f { print } f && /^}/ { exit }' "$conf" ;;
	esac
}
# seq NAME Enable|Disable: the csets of that sequence, one per line
seq() { section "$1" | awk -v s="$2Sequence" '$1 == s { f = 1; next } f && /^\t\]/ { exit } f && /cset/ { sub(/^[ \t]+/, ""); print }'; }
has() { seq "$1" "$2" | grep -qxF "cset \"name='$3' $4\""; }

VOICE_EAR="SLIMBUS_0_RX Voice Mixer VoiceMMode1"
VOICE_SPK="QUAT_MI2S_RX Voice Mixer VoiceMMode1"
MM1_EAR="SLIMBUS_0_RX Audio Mixer MultiMedia1"
MM1_SPK="QUAT_MI2S_RX Audio Mixer MultiMedia1"

# the verb plays the call's voice nowhere itself: a playback Voice Mixer route there would stay on with the speaker
seq verb Enable | grep -q ' Voice Mixer ' && fail "the verb routes the voice to a port itself" ||
	ok "the verb leaves the voice's port to the device"
has verb Enable "VoiceMMode1 Capture Mixer SLIMBUS_0_TX" 1 && ok "the verb still takes the call's microphone" ||
	fail "the verb no longer takes the microphone"

has Earpiece Enable "$VOICE_EAR" 1 && ok "Earpiece routes the voice to the earpiece" || fail "Earpiece does not route the voice"
has Earpiece Disable "$VOICE_EAR" 0 && ok "Earpiece takes the voice off the earpiece when left" ||
	fail "the voice stays on the earpiece after Earpiece"
seq Earpiece Enable | grep -q 'QUAT_MI2S_RX' && fail "Earpiece routes to the loudspeaker" || ok "Earpiece leaves the loudspeaker off"

# MultiMedia1 has one port at a time: the speaker takes it, the earpiece has to take it back. PipeWire opens the PCM with
# the verb alone, and drops both profiles when it has no port then.
has Earpiece Enable "$MM1_EAR" 1 && ok "Earpiece takes MultiMedia1 back from the loudspeaker" ||
	fail "no sound on the earpiece after the speaker was on"
has verb Enable "$MM1_EAR" 1 && ok "the verb gives MultiMedia1 a port, for PipeWire's probe" ||
	fail "the verb leaves MultiMedia1 without a port: PipeWire drops the Voice Call profiles"

has Speaker Enable "$VOICE_SPK" 1 && ok "Speaker routes the voice to the loudspeaker" || fail "Speaker does not route the voice"
has Speaker Enable "$MM1_SPK" 1 && ok "Speaker plays MultiMedia1 (tones in the call) on the loudspeaker" ||
	fail "Speaker does not play MultiMedia1"
has Speaker Disable "$VOICE_SPK" 0 && has Speaker Disable "$MM1_SPK" 0 && ok "Speaker takes both off when left" ||
	fail "Speaker leaves a route on"
has Speaker Enable "$VOICE_EAR" 0 && ok "Speaker takes the voice off the earpiece (the HiFi verb leaves it on)" ||
	fail "the voice stays on the earpiece with the speaker on"

# alsaucm: the file parses, has both devices, and both play on the same PCM
if command -v alsaucm > /dev/null 2>&1; then
	mkdir -p "$t/ucm2/conf.virt.d" "$t/ucm2/OnePlus/fajita"
	printf 'Syntax 4\nUseCasePath.virt {\n\tDirectory "conf.virt.d"\n\tFile "${OpenName}.conf"\n}\n' > "$t/ucm2/ucm.conf"
	printf 'Syntax 4\nSectionUseCase."Voice Call" {\n\tFile "/OnePlus/fajita/VoiceCall.conf"\n\tComment "Make a phone call"\n}\n' \
		> "$t/ucm2/conf.virt.d/Fajita.conf"
	# a configuration for no card has no ${CardId}: card 0, as on the 6T
	sed 's/\${CardId}/0/g' "$conf" > "$t/ucm2/OnePlus/fajita/VoiceCall.conf"
	ucm() { ALSA_CONFIG_UCM2=$t/ucm2 alsaucm -c Fajita "$@" 2> "$t/err"; }
	devs=$(ucm list '_devices/Voice Call' | sed -n 's/^ *[0-9]*: //p' | tr '\n' ' ')
	case " $devs" in *" Earpiece "*) e=1 ;; *) e= ;; esac
	case " $devs" in *" Speaker "*) s=1 ;; *) s= ;; esac
	[ -n "$e" ] && [ -n "$s" ] && ok "alsaucm reads it: devices $devs" ||
		fail "alsaucm: no Earpiece and Speaker in '$devs': $(cat "$t/err")"
	pcm() { ucm get "PlaybackPCM/$1/Voice Call" | sed 's/.*=//'; }
	prio() { ucm get "PlaybackPriority/$1/Voice Call" | sed 's/.*=//'; }
	e=$(pcm Earpiece) s=$(pcm Speaker)
	[ -n "$e" ] && [ "$e" = "$s" ] && ok "earpiece and loudspeaker play on one PCM ($e)" ||
		fail "earpiece on '$e', loudspeaker on '$s': not one PCM"
	[ "$(prio Earpiece)" -gt "$(prio Speaker)" ] 2> /dev/null && ok "a call starts on the earpiece (higher priority)" ||
		fail "the loudspeaker outranks the earpiece"
else
	echo "  skip: no alsaucm"
fi

[ "$FAILS" = 0 ] || { echo "$FAILS failed"; exit 1; }
echo "all ok"
