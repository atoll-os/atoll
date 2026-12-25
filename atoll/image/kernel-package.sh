#!/bin/sh
# kernel-package.sh MODULES_DIR BOOT_IMG RELEASE OUT: the package atoll-kernel-KVER of one of the 6T's kernels, in OUT.
# MODULES_DIR is .../KVER with modules.dep, BOOT_IMG the boot image Atoll shipped with it, RELEASE its linux-fajita
# release (fajita-7.4.0-rc2-3). In the package:
#   /usr/lib/modules/KVER              the modules
#   /usr/lib/atoll-kernel/KVER         boot.img and info (its size, sha256, the phone it is for)
# One package per kernel, so that a new kernel leaves the old one its modules: without them the old boot image starts
# without modem and Wi-Fi. Modules and image together are a complete way back.
# No maintainer script writes a boot partition; that is "atoll-kernel write", which a person calls.
# The package Replaces the device package's files: until now that one had the modules (split-kernel.sh).
set -eu
here=$(cd "$(dirname "$0")" && pwd)
M=${1:?usage: kernel-package.sh MODULES_DIR BOOT_IMG RELEASE OUT}
IMG=${2:?} REL=${3:?} OUT=${4:?}
M=$(cd "$M" && pwd)
KV=${M##*/}
P=atoll-kernel-$KV
COMPAT=oneplus,fajita
DEV=vibeos-device-nura-oneplus-fajita
die() { echo "kernel-package: $*" >&2; exit 1; }
[ -s "$M/modules.dep" ] && [ -d "$M/kernel" ] || die "$M has no modules.dep or no kernel/"
case $KV in *[!a-z0-9.+-]*) die "kernel $KV: no package name" ;; esac
# fajita-7.4.0-rc2-3 -> 7.4.0~rc2.3: a release candidate sorts below its release, the third build below the tenth
V=$(printf '%s\n' "${REL#fajita-}" | sed 's/-rc/~rc/; s/-/./g')
case $V in [0-9]*) ;; *) die "release $REL: no version" ;; esac
in=$(python3 -I - "$IMG" <<'PY'
import re, struct, sys, zlib
b = open(sys.argv[1], 'rb').read()
if b[:8] == b'ANDROID!':
    n, page = struct.unpack_from('<I', b, 8)[0], struct.unpack_from('<I', b, 36)[0]
    k = zlib.decompressobj(31).decompress(b[page:page + n])
    m = re.search(rb'Linux version (\S+) ', k)
    print(m[1].decode() if m else '')
PY
)
[ "$in" = "$KV" ] || die "$IMG holds kernel '$in', the modules are for $KV"

mkdir -p "$OUT"
W=$(mktemp -d)
trap 'rm -rf "$W"' EXIT
D=$W/p
mkdir -p "$D/DEBIAN" "$D/usr/lib/modules" "$D/usr/lib/atoll-kernel/$KV"
cp -a "$M" "$D/usr/lib/modules/"
rm -rf "$D/usr/lib/modules/$KV/build" "$D/usr/lib/modules/$KV/source"
cp "$IMG" "$D/usr/lib/atoll-kernel/$KV/boot.img"
printf 'kver=%s\nrelease=%s\ncompatible=%s\nsize=%s\nsha256=%s\n' "$KV" "$REL" "$COMPAT" "$(stat -c %s "$IMG")" \
	"$(sha256sum < "$IMG" | cut -d' ' -f1)" > "$D/usr/lib/atoll-kernel/$KV/info"
find "$D/usr" -type d -exec chmod 755 {} +
find "$D/usr" -type f -exec chmod 644 {} +
(cd "$D/usr/lib/modules/$KV" && find kernel -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum) > "$D/DEBIAN/modules.sha256"
SIZE=$(du -sk "$D/usr" | cut -f1)
cat > "$D/DEBIAN/control" <<EOF
Package: $P
Version: $V-1
Architecture: arm64
Maintainer: Pascal Garber <pascal@artandcode.studio>
Section: kernel
Priority: optional
Installed-Size: $SIZE
Replaces: $DEV
Depends: kmod
Description: kernel $KV of the OnePlus 6T: modules and boot image
 The modules of $REL, and the boot image that belongs to them.
 Installing it changes nothing about what the phone starts:
 "sudo atoll-kernel write $KV" does.
EOF
cat > "$D/DEBIAN/preinst" <<EOF
#!/bin/sh
set -e
K=$KV NEED=$SIZE
EOF
cat >> "$D/DEBIAN/preinst" <<'EOF'
case $1 in install | upgrade) ;; *) exit 0 ;; esac
no() { echo "atoll-kernel-$K: $*. Nothing was changed" >&2; exit 1; }
# modules of the same name that are not these: another build of that kernel, copied here by hand or from a trial. Each
# build signs its modules with a key of its own, so the kernel in boot_a would not take ours
if [ -d "/usr/lib/modules/$K/kernel" ]; then
	list=$(dirname "$0")/modules.sha256
	other=$(cd "/usr/lib/modules/$K" && find kernel -name '*.ko*' ! -name '*.dpkg-*' -type f -print0 | xargs -0 -r sha256sum | grep -vxF -f "$list" | wc -l)
	[ "$other" = 0 ] || no "/usr/lib/modules/$K holds another build of this kernel ($other files differ)"
fi
free=$(df -Pk /usr | awk 'NR == 2 { print $4 }')
[ "$free" -gt $((NEED + 32768)) ] || no "it needs $(((NEED + 32768) / 1024)) MiB of free space, there are $((free / 1024))"
exit 0
EOF
{ printf '#!/bin/sh\nset -e\nK=%s\n' "$KV"; cat "$here/kept-modules.sh"; } > "$D/DEBIAN/postinst"
cat >> "$D/DEBIAN/postinst" <<'EOF'
if [ "$1" = configure ]; then
	back
	depmod -a "$K" || true
	echo "atoll-kernel-$K: installed. What the phone starts is unchanged (atoll-kernel list)"
fi
exit 0
EOF
cat > "$D/DEBIAN/prerm" <<EOF
#!/bin/sh
set -e
K=$KV
EOF
cat >> "$D/DEBIAN/prerm" <<'EOF'
[ "$1" = remove ] || exit 0
no() { echo "atoll-kernel-$K: $*. It stays" >&2; exit 1; }
[ "$(uname -r)" != "$K" ] || no "this kernel is running"
size=$(sed -n 's/^size=//p' "/usr/lib/atoll-kernel/$K/info") sum=$(sed -n 's/^sha256=//p' "/usr/lib/atoll-kernel/$K/info")
for b in /dev/disk/by-partlabel/boot_a /dev/disk/by-partlabel/boot_b; do
	[ -r "$b" ] && [ -n "$size" ] || continue
	[ "$(head -c "$size" "$b" | sha256sum | cut -d' ' -f1)" != "$sum" ] || no "$(basename "$b") holds this kernel, the phone starts it"
done
exit 0
EOF
cat > "$D/DEBIAN/postrm" <<EOF
#!/bin/sh
set -e
# depmod's files in there belong to no package
[ "\$1" != remove ] || [ -d /usr/lib/modules/$KV/kernel ] || rm -rf /usr/lib/modules/$KV
exit 0
EOF
for s in preinst postinst prerm postrm; do chmod 755 "$D/DEBIAN/$s"; sh -n "$D/DEBIAN/$s"; done
find "$D" -newermt '@1700000000' -exec touch -h -d @1700000000 {} +
# the modules are zstd already, the image's parts are compressed, too: little to win, much to wait for on the phone
SOURCE_DATE_EPOCH=1700000000 dpkg-deb --root-owner-group -Zxz -z1 -b "$D" "$OUT/${P}_$V-1_arm64.deb" > /dev/null
echo "$OUT/${P}_$V-1_arm64.deb"
