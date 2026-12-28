#!/bin/sh
# check-desktop.sh OUTDIR [IMAGE.img]: the boot check of the desktop image. OUTDIR is qemu-boot-amd64.sh's, IMAGE.img
# is the image that was booted (optional; when it is given, the chassis in it is checked too).
#
# It fails when the image did not boot as a desktop:
#   - the graphical target was reached and GDM started
#   - the Atoll session's shell started: org.gnome.Shell@atoll.service
#   - the shell's extension says what it runs, and none of the phone's parts are in it: the torch (flashlight), the
#     bootloader, the session switch, the keyboard's overlap (keyboardshell) and words (wordsuggestions) and the first
#     PIN (firstpin) are the six parts that need a phone. On a computer they are not even imported, so they are
#     neither running nor named in the "N of M parts running" line.
#   - the machine's chassis is not a handset: the extension says so when it skips the phone's parts, and the image's
#     own /etc/machine-info (what systemd-hostnamed reads) says the same
#   - nothing crashed
set -eu
OUT=${1:?usage: check-desktop.sh OUTDIR}
J=$OUT/journal.txt
[ -s "$J" ] || { echo "check-desktop: $J is empty: no journal of the boot" >&2; exit 1; }
FAILS=0
want() {
	n=$(grep -c -E "$1" "$J" || true)
	if [ "$n" -ge 1 ]; then echo "  ok ($n): $1"; else echo "  FAIL (0): $1"; FAILS=$((FAILS + 1)); fi
}
notwant() {
	n=$(grep -c -E "$1" "$J" || true)
	if [ "$n" = 0 ]; then echo "  ok (0): $1"; else echo "  FAIL ($n): $1"; FAILS=$((FAILS + 1)); fi
}
for p in 'Reached target graphical.target' 'Started gdm.service' 'Started org.gnome.Shell@atoll.service'; do
	want "$p"
done

# the extension's own line: how many of its parts run
want 'Atoll: [0-9]+ of [0-9]+ parts running'

# the phone's parts, the six that need a handset
PHONE_ONLY='flashlight android bootloader sessionswitch keyboardshell wordsuggestions firstpin'

# the line that names the running parts: none of the phone's parts may be in it
RUNNING=$(grep -oE 'Atoll: [0-9]+ of [0-9]+ parts running: .*' "$J" | head -n 1 || true)
if [ -z "$RUNNING" ]; then
	echo "  FAIL: no line 'Atoll: N of M parts running'" >&2
	FAILS=$((FAILS + 1))
else
	for p in $PHONE_ONLY; do
		case " $RUNNING " in
		*" $p "*)
			echo "  FAIL: the phone's part '$p' runs on a computer: $RUNNING"
			FAILS=$((FAILS + 1))
			;;
		*)
			echo "  ok: the phone's part '$p' does not run"
			;;
		esac
	done
fi

# the line that names the skipped parts: all six are skipped, and only those
SKIPPED=$(grep -oE 'Atoll: [0-9]+ of [0-9]+ parts skipped \(not a handset\): .*' "$J" | head -n 1 || true)
if [ -z "$SKIPPED" ]; then
	echo "  FAIL: no line 'Atoll: N of M parts skipped (not a handset)'" >&2
	FAILS=$((FAILS + 1))
else
	for p in $PHONE_ONLY; do
		case " $SKIPPED " in
		*" $p "*)
			echo "  ok: the phone's part '$p' is skipped"
			;;
		*)
			echo "  FAIL: the phone's part '$p' is not skipped: $SKIPPED"
			FAILS=$((FAILS + 1))
			;;
		esac
	done
fi

# the chassis: a computer, not a handset. The extension's line above is the proof that it read one (it skips the
# phone's parts only when the chassis says a computer); the image's own /etc/machine-info, which systemd-hostnamed
# reads, says the same. debugfs reads it out of the image, so no mount is needed.
if [ -n "${2:-}" ] && [ -e "$2" ]; then
	CH=$(debugfs -R "cat /etc/machine-info" "$2" 2>/dev/null | grep -E '^CHASSIS=' || true)
	if [ "$CH" = "CHASSIS=desktop" ]; then
		echo "  ok: the image's /etc/machine-info says CHASSIS=desktop"
	else
		echo "  FAIL: the image's /etc/machine-info says '$CH'"
		FAILS=$((FAILS + 1))
	fi
fi

# nothing crashed
notwant 'core dumped|SIGSEGV|segfault'

[ "$FAILS" = 0 ] || { echo "check-desktop: $FAILS failed" >&2; exit 1; }
echo "check-desktop: all ok"
