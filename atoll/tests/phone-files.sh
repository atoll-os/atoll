#!/bin/sh
# atoll-phone's settings for storage, folders and style, alone and beside VibeOS's files for the same: the phone's own
# partitions are ignored by udisks and a card or a USB drive is not (the real udev on made-up disks), a user's folders get
# English names in a German session (the real xdg-user-dirs-update with the environment the unit gives it), and the
# default style is dark. Not here: Files, and udisks itself.
#
# phone-files.sh PHONE.deb
set -eu

FAILS=0
ok() { echo "  ok: $*"; }
fail() { echo "  FAIL: $*"; FAILS=$((FAILS + 1)); }

here=$(cd "$(dirname "$0")" && pwd)
vibeos=$here/../../session
t=$(mktemp -d)
rules=/run/udev/rules.d
trap 'rm -rf "${t:?}"; rm -f "$rules/90-atoll-internal-storage.rules" "$rules/90-vibeos-internal-storage.rules"' EXIT
dpkg-deb -x "$1" "$t/deb"
user=$t/deb/usr/lib/systemd/user
[ -n "${ATOLL_TEST_THROWAWAY:-}" ] || { echo "phone-files.sh: puts rules into $rules, needs ATOLL_TEST_THROWAWAY=1" >&2; exit 2; }

# disk NAME PATH ID_PATH [ATTRIBUTE]: a disk for umockdev; an MMC card is the parent of its disk and has a type
disk() {
	if [ -n "${4:-}" ]; then printf 'P: %s\nE: SUBSYSTEM=mmc\nE: DEVTYPE=mmc\nA: type=%s\n\n' "${2%/block/*}" "$4"; fi
	printf 'P: %s\nN: %s\nE: DEVNAME=/dev/%s\nE: DEVTYPE=disk\nE: SUBSYSTEM=block\nE: ID_PATH=%s\nA: size=100\n\n' "$2" "$1" "$1" "$3"
}
ufs=/devices/platform/soc@0/1d84000.ufshc/host0/target0:0:0/0:0:0:0/block/sda
emmc=/devices/platform/soc@0/7c4000.mmc/mmc_host/mmc1/mmc1:0001/block/mmcblk1
card=/devices/platform/soc@0/8804000.mmc/mmc_host/mmc0/mmc0:aaaa/block/mmcblk0
usb=/devices/platform/soc@0/a600000.usb/xhci-hcd.0/usb1/1-1/1-1:1.0/host1/target1:0:0/1:0:0:0/block/sdb
{
	disk sda $ufs platform-1d84000.ufshc-scsi-0:0:0:0
	disk mmcblk1 $emmc platform-7c4000.mmc MMC
	disk mmcblk0 $card platform-8804000.mmc SD
	disk sdb $usb platform-a600000.usb-usb-0:1:1.0-scsi-0:0:0:0
} > "$t/disks"
ignored() { umockdev-run --device "$t/disks" -- udevadm test "$1" 2>&1 | sed -n 's/^ *UDISKS_IGNORE=//p'; }
storage() { # WHAT WANTED-FOR-OWN
	v="$(ignored $ufs)/$(ignored $emmc)/$(ignored $card)/$(ignored $usb)"
	if [ "$v" = "$2/$2//" ]; then ok "$1: UFS '$2', eMMC '$2', SD card '', USB drive ''"; else fail "$1: UFS/eMMC/SD/USB are '$v'"; fi
}

echo "the phone's own storage"
r=$t/deb/usr/lib/udev/rules.d/90-atoll-internal-storage.rules
mkdir -p $rules
if m=$(udevadm verify --no-summary "$r" 2>&1); then ok "udevadm verify"; else fail "udevadm verify: $m"; fi
storage "without the rule" ""
cp "$r" $rules/
storage "ignored by udisks" 1
cp "$vibeos/90-vibeos-internal-storage.rules" $rules/
storage "beside VibeOS's rule" 1
rm $rules/90-vibeos-internal-storage.rules

echo "the user's folders"
localedef -i de_DE -f UTF-8 "$t/de_DE.UTF-8" 2> /dev/null || true
# folders NAME [VAR=VALUE...]: what xdg-user-dirs-update makes in a German session with these variables
folders() {
	h=$t/$1
	shift
	mkdir -p "$h"
	env -i PATH=/usr/bin:/bin HOME="$h" LOCPATH="$t" LANG=de_DE.UTF-8 LANGUAGE=de "$@" xdg-user-dirs-update
	[ -d "$h/Documents" ] && echo English || { [ -d "$h/Dokumente" ] && echo German || echo none; }
}
# the unit's variables, from each Environment= of the drop-ins (words without quotes)
environment() { cat "$@" | sed -n 's/^Environment=//p' | tr '\n' ' '; }
v=$(folders plain)
if [ "$v" = German ]; then ok "without the drop-in they are German"; else fail "without the drop-in: $v"; fi
e=$(environment "$user/xdg-user-dirs.service.d/60-atoll.conf")
# shellcheck disable=SC2086 # a word for each variable
v=$(folders ours $e)
if [ "$v" = English ]; then ok "with it English"; else fail "with the drop-in: $v"; fi
e=$(environment "$vibeos/systemd-user/xdg-user-dirs.service.d/50-vibeos.conf" "$user/xdg-user-dirs.service.d/60-atoll.conf")
# shellcheck disable=SC2086
v=$(folders both $e)
if [ "$v" = English ]; then ok "beside VibeOS's too"; else fail "beside VibeOS's: $v"; fi
# the question about renaming: Debian's unit (xdg-user-dirs-gtk 0.16-1) starts nothing any more
printf '[Service]\nExecStart=/usr/bin/xdg-user-dirs-gtk-update\n' > "$user/user-dirs-update-gtk.service"
cp "$vibeos/systemd-user/user-dirs-update-gtk.service.d/50-vibeos.conf" "$user/user-dirs-update-gtk.service.d/"
for f in 50-vibeos.conf ""; do
	v=$(cat "$user/user-dirs-update-gtk.service" "$user/user-dirs-update-gtk.service.d/"*.conf |
		awk '/^ExecStart=$/ { l = ""; next } /^ExecStart=/ { l = l substr($0, 11) ";" } END { print l }')
	if [ "$v" = "/bin/true;" ]; then ok "GNOME does not ask about them (${f:-Atoll's alone})"; else fail "user-dirs-update-gtk starts: $v"; fi
	[ -z "$f" ] || rm "$user/user-dirs-update-gtk.service.d/$f"
done

echo "the style"
s=/usr/share/glib-2.0/schemas
mkdir "$t/schemas"
cp $s/org.gnome.desktop.interface.gschema.xml $s/org.gnome.desktop.enums.xml "$t/schemas/"
style() { glib-compile-schemas --strict "$t/schemas" && GSETTINGS_SCHEMA_DIR=$t/schemas GSETTINGS_BACKEND=memory gsettings get org.gnome.desktop.interface color-scheme; }
v=$(style)
if [ "$v" = "'default'" ]; then ok "GNOME's own is $v"; else fail "GNOME's own is $v"; fi
cp "$t/deb$s/"*.gschema.override "$t/schemas/" || fail "no override in the package"
v=$(style)
if [ "$v" = "'prefer-dark'" ]; then ok "with the package $v"; else fail "with the package $v"; fi
[ "$FAILS" = 0 ] || { echo "$FAILS failed"; exit 1; }
