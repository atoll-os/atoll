#!/bin/sh
# atoll-phone's rule for Venus's video encoder: on no phone can a user open it unless the kernel says that it is safe, and
# the decoder and the cameras are as before. The real udev with all of Debian's rules, on made-up devices (umockdev).
# Not here: the encoder itself, and GStreamer, which leaves out a device that it cannot open (gstv4l2.c).
#
# venus-encoder.sh PHONE.deb
set -eu

FAILS=0
ok() { echo "  ok: $*"; }
fail() { echo "  FAIL: $*"; FAILS=$((FAILS + 1)); }
name=72-atoll-venus-encoder.rules
rules=/run/udev/rules.d
[ -n "${ATOLL_TEST_THROWAWAY:-}" ] || { echo "venus-encoder.sh: puts a rule into $rules, needs ATOLL_TEST_THROWAWAY=1" >&2; exit 2; }
t=$(mktemp -d)
trap 'rm -rf "${t:?}"; rm -f "$rules/$name"' EXIT
dpkg-deb -x "$1" "$t/deb"

echo "the video encoder of Qualcomm's Venus"
r=$t/deb/usr/lib/udev/rules.d/$name
[ -f "$r" ] || { echo "  FAIL: no $name in the package"; exit 1; }
if m=$(udevadm verify --no-summary "$r" 2>&1); then ok "udevadm verify"; else fail "udevadm verify: $m"; fi
# udevadm test does not run a PROGRAM and takes it as true, so a condition of that kind would go unseen below
if grep -v '^#' "$r" | grep -qE 'PROGRAM|IMPORT|device-tree'; then fail "the rule holds on some phones only"; else ok "the rule asks for no phone"; fi

venus=/devices/platform/soc@0/aa00000.video-codec
video() { # NUMBER PARENT NAME
	printf 'P: %s/video4linux/video%s\nN: video%s\nE: DEVNAME=/dev/video%s\nE: SUBSYSTEM=video4linux\nE: MAJOR=81\nE: MINOR=%s\nA: name=%s\n\n' \
		"$2" "$1" "$1" "$1" "$1" "$3"
}
{
	video 12 $venus:video-core0 qcom-venus-decoder
	video 13 $venus:video-core1 qcom-venus-encoder
	video 0 /devices/platform/soc@0/acb3000.camss msm_vfe0_rdi0
} > "$t/devices"
# access PATH: "MODE GROUP" that udev gives the device, "user" if the person logged in gets it too. An unset mode is 660,
# the kernel's with a group.
# SAFE is what the kernel's enc_safe reads, empty for a kernel without it.
SAFE=
access() {
	# shellcheck disable=SC2016 # expanded inside, where umockdev has set its own /sys
	SAFE=$SAFE umockdev-run --device "$t/devices" -- sh -c '
		m=$UMOCKDEV_DIR/sys/module/venus_enc/parameters
		mkdir -p "$m"
		[ -z "$SAFE" ] || echo "$SAFE" > "$m/enc_safe"
		udevadm test "/sys$1"' sh "$1" > "$t/out" 2>&1 || true
	awk '
		/^Device node permission:/ { getline; mode = $1 }
		/^Device node owner group:/ { getline; group = $1 }
		/^[A-Z]/ { current = /^Current Tags:/ }
		current && $1 == "uaccess" { user = " user" }
		END { print (mode == "" ? "0660" : mode), group user }' "$t/out"
}
expect() { # WHAT PATH ACCESS
	got=$(access "$2")
	if [ "$got" = "$3" ]; then ok "$1: $got"; else fail "$1: $got, expected $3"; fi
}
encoder=$venus:video-core1/video4linux/video13
decoder=$venus:video-core0/video4linux/video12
camera=/devices/platform/soc@0/acb3000.camss/video4linux/video0

mkdir -p "$rules"
expect "without the rule, the encoder" $encoder "0660 video user"
cp "$r" "$rules/$name"
expect "the encoder" $encoder "0000 root"
expect "the decoder" $decoder "0660 video user"
expect "the camera" $camera "0660 video user"
SAFE=1
expect "the encoder, enc_safe with a value nobody writes" $encoder "0000 root"
SAFE=N
expect "the encoder, enc_safe=0 on the command line" $encoder "0000 root"
SAFE=Y
expect "the encoder of a kernel with the fixes" $encoder "0660 video user"
expect "its decoder" $decoder "0660 video user"
SAFE=

[ "$FAILS" = 0 ] || { echo "$FAILS failed"; exit 1; }
echo "all ok"
