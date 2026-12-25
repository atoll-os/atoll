#!/bin/sh
# device-zip.sh IN OUT VERSION: the OnePlus 6T's device zip, with VibeOS's converter (image/nura/nura-to-vibeos) from
# the Nura build and the linux-fajita kernel that device-fetch.sh put into IN (fajita-pins.env has the pins). OUT gets,
# named for Atoll's release:
#   atoll-VERSION-device-fajita.zip        the device zip (LineageOS recovery installs it after the system zip)
#   atoll-VERSION-device-fajita-boot.img   its boot image, for "fastboot boot" (writes nothing to the phone)
#   packages/                              the device package and the kernels' packages (split-kernel.sh), for a phone
#                                          that runs Atoll already
#   device-report.txt                      the converter's report (inputs with sha256, what was carried over)
#   device-inputs.txt                      device-fetch.sh's list of inputs
# Builds the initramfs helper first (image/nura/initramfs). Needs the converter's own needs (image/nura/README.md,
# "Needs"), debian-archive-keyring (DEBIAN_KEYRING is not read by the converter: it wants the file at
# /usr/share/keyrings/debian-archive-keyring.gpg) and a C compiler for arm64 (aarch64-linux-gnu-gcc, or any gcc on an
# arm64 host: the Makefile's CROSS_CC). NURA_CACHE: the converter's Debian package cache; NURA_WORK_DIR: its work dir.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
. "$here/fajita-pins.env"
IN=${1:?usage: device-zip.sh IN OUT VERSION}
OUT=${2:?usage: device-zip.sh IN OUT VERSION}
V=${3:?usage: device-zip.sh IN OUT VERSION}
root=$(cd "$here/../.." && pwd)
for f in "$IN/update-binary" "$IN/device-inputs.txt"; do [ -s "$f" ] || { echo "device-zip: no $f (device-fetch.sh)" >&2; exit 1; }; done
[ -d "$IN/kernel" ] || { echo "device-zip: $IN has no kernel/ (device-fetch.sh)" >&2; exit 1; }
[ ! -e "$OUT" ] || { echo "device-zip: $OUT exists" >&2; exit 1; }
mkdir -p "$OUT/conv"
IN=$(cd "$IN" && pwd)
OUT=$(cd "$OUT" && pwd)

# VibeOS's list of the system image's packages, with Atoll's (system.sh installs them) over it
cat "$root/image/nura/data/system-packages.txt" "$here/system-packages.atoll" "$here/archive-builds.atoll" \
	> "$OUT/system-packages.txt"
make -C "$root/image/nura/initramfs" CROSS_CC="${CROSS_CC:-$(command -v aarch64-linux-gnu-gcc || echo gcc)}"
UPDATE_BINARY="$IN/update-binary" "$root/image/nura/nura-to-vibeos" \
	--out "$OUT/conv" \
	--work "${NURA_WORK_DIR:-$OUT/work}" \
	--cache "${NURA_CACHE:-$HOME/.cache/nura-to-vibeos}" \
	--kernel "$IN/kernel" \
	--system-packages "$OUT/system-packages.txt" \
	--cmdline-add "$FAJITA_CMDLINE_ADD" \
	"$NURA_BUILD_URL"

set -- "$OUT"/conv/vibeos-device-oneplus-fajita_*.zip
[ $# = 1 ] && [ -f "$1" ] || { echo "device-zip: not exactly one device zip in $OUT/conv" >&2; exit 1; }
base=${1%.zip}
mv "$base.zip" "$OUT/atoll-$V-device-fajita.zip"
mv "$base-boot.img" "$OUT/atoll-$V-device-fajita-boot.img"
mv "$base.txt" "$OUT/device-report.txt"
cp "$IN/device-inputs.txt" "$OUT/device-inputs.txt"
rm -rf "$OUT/conv"
# the kernel in a package of its own, with the previous one's beside it
previous=
[ ! -d "$IN/previous" ] || previous=$IN/previous
"$here/split-kernel.sh" "$OUT/atoll-$V-device-fajita.zip" "$IN/kernel" "$FAJITA_KERNEL_RELEASE" "$OUT/packages" ${previous:+"$previous"}
{
	echo
	echo "after the conversion (atoll/image/split-kernel.sh), the kernel is in packages of its own:"
	(cd "$OUT/packages" && sha256sum -- *.deb | sed 's/^/  /')
} >> "$OUT/device-report.txt"
rm "$OUT/system-packages.txt"
ls -l "$OUT"
