#!/bin/sh
# device-fetch.sh OUT: the OnePlus 6T device zip's inputs, in OUT (new), as nura-to-vibeos's --kernel wants them (the
# pins are fajita-pins.env's):
#   kernel/   the linux-fajita release's Image.gz-dtb, config, SOURCE and SHA256SUMS, its modules tar unpacked
#   previous/ (only with FAJITA_KERNEL_PREVIOUS) that release's modules, its name and the boot image Atoll shipped with it
#   update-binary  LineageOS's updater (lineage-fetch.sh)
#   device-inputs.txt  every input with its sha256, for the release notes
# The release's userspace tars (+fajita builds of libcamera 0.7, ModemManager and NetworkManager) are not taken: the
# system image carries Atoll's builds of those from Atoll's archive (archive-builds.atoll), and the device zip's first
# boot held every package it brought, which kept the 6T off them (atoll-os/atoll: libcamera 0.8 without the 6T's IPA
# modules, so GNOME Snapshot found no camera, measured 2026-12-19).
# Every file is checked against the release's SHA256SUMS. Needs gh (a token in GH_TOKEN), curl, python3, tar, unzip
# and the network; no root.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
. "$here/fajita-pins.env"
OUT=${1:?usage: device-fetch.sh OUT}
[ ! -e "$OUT" ] || { echo "$OUT exists" >&2; exit 1; }
mkdir -p "$OUT/release" "$OUT/kernel"
OUT=$(cd "$OUT" && pwd)

newest=$(gh release list -R "$FAJITA_KERNEL_REPO" --limit 1 --json tagName --jq '.[0].tagName' 2> /dev/null || true)
if [ -n "$newest" ] && [ "$newest" != "$FAJITA_KERNEL_RELEASE" ]; then
	echo "device-fetch: note: $FAJITA_KERNEL_REPO's newest release is $newest, pinned is $FAJITA_KERNEL_RELEASE (fajita-pins.env)"
fi
gh release download "$FAJITA_KERNEL_RELEASE" -R "$FAJITA_KERNEL_REPO" -D "$OUT/release" \
	-p 'Image.gz-dtb-*' -p 'config-*' -p 'modules-*.tar.gz' -p SOURCE -p SHA256SUMS
(
	cd "$OUT/release"
	sha256sum -c --quiet --ignore-missing SHA256SUMS
	for f in *; do
		[ "$f" = SHA256SUMS ] && continue
		awk -v n="$f" '$2 == n { f = 1 } END { exit !f }' SHA256SUMS ||
			{ echo "device-fetch: $f is not in the release's SHA256SUMS" >&2; exit 1; }
	done
)
mv "$OUT"/release/Image.gz-dtb-* "$OUT"/release/config-* "$OUT/release/SOURCE" "$OUT/release/SHA256SUMS" "$OUT/kernel/"
tar -xzf "$OUT"/release/modules-*.tar.gz -C "$OUT/kernel"
[ "$(ls -d "$OUT"/kernel/*/modules.dep | wc -l)" = 1 ] ||
	{ echo "device-fetch: the modules tar does not hold exactly one KERNELRELEASE/modules.dep" >&2; exit 1; }

if [ -n "$FAJITA_KERNEL_PREVIOUS" ]; then
	[ -n "$FAJITA_KERNEL_PREVIOUS_ATOLL" ] || { echo "device-fetch: FAJITA_KERNEL_PREVIOUS without FAJITA_KERNEL_PREVIOUS_ATOLL" >&2; exit 1; }
	mkdir -p "$OUT/previous" "$OUT/pk" "$OUT/pa"
	gh release download "$FAJITA_KERNEL_PREVIOUS" -R "$FAJITA_KERNEL_REPO" -D "$OUT/pk" -p 'modules-*.tar.gz' -p SHA256SUMS
	gh release download "$FAJITA_KERNEL_PREVIOUS_ATOLL" -R atoll-os/atoll -D "$OUT/pa" -p '*-device-fajita-boot.img' -p SHA256SUMS
	for d in pk pa; do
		(cd "$OUT/$d" && sha256sum --strict --ignore-missing -c SHA256SUMS && [ "$(ls | wc -l)" = 2 ]) ||
			{ echo "device-fetch: the previous kernel's files are not those in SHA256SUMS" >&2; exit 1; }
	done
	tar -xzf "$OUT"/pk/modules-*.tar.gz -C "$OUT/previous"
	mv "$OUT"/pa/*-device-fajita-boot.img "$OUT/previous/boot.img"
	echo "$FAJITA_KERNEL_PREVIOUS" > "$OUT/previous/release"
	rm -rf "$OUT/pk" "$OUT/pa"
fi

sh "$here/lineage-fetch.sh" "$OUT" update-binary
{
	echo "kernel-release $FAJITA_KERNEL_RELEASE ($FAJITA_KERNEL_REPO)"
	sed 's/^/SOURCE: /' "$OUT/kernel/SOURCE"
	(cd "$OUT/release" && sha256sum -- *)
	[ -z "$FAJITA_KERNEL_PREVIOUS" ] ||
		echo "previous-kernel $FAJITA_KERNEL_PREVIOUS (its boot image from $FAJITA_KERNEL_PREVIOUS_ATOLL, sha256 $(sha256sum < "$OUT/previous/boot.img" | cut -d' ' -f1))"
	echo "nura-build $NURA_BUILD_URL"
	echo "cmdline-add $FAJITA_CMDLINE_ADD"
	sed 's/^/lineageos: /' "$OUT/lineage-inputs.txt"
} > "$OUT/device-inputs.txt"
rm -rf "$OUT/release"
echo "device-fetch: $OUT (kernel $FAJITA_KERNEL_RELEASE)"
