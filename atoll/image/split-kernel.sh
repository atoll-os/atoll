#!/bin/sh
# split-kernel.sh ZIP KERNEL_DIR RELEASE PACKAGES [PREVIOUS]: takes the kernel out of the device package of ZIP (made by
# nura-to-vibeos) and gives it a package of its own, atoll-kernel-KVER (kernel-package.sh). ZIP is changed in place.
# KERNEL_DIR has the modules as KVER/, the boot image is the one in ZIP. PREVIOUS (device-fetch.sh) is a folder with the
# previous release's KVER/, boot.img and "release": its package comes along, so that a phone with that kernel keeps
# its modules. PACKAGES (new) gets the device package and the kernel packages once more, for a phone that runs Atoll
# already: "sudo dpkg -i" of all of them.
#
# The device package used to hold the modules. dpkg removes what a package's next version no longer has, so each new
# kernel took the modules of the one in the boot partition, which no package writes: the next start had no modem and
# no Wi-Fi. Now it holds no modules and depends on the kernel's package. As an upgrade it is unpacked only after that
# one: else dpkg would remove the old modules and stop there, unconfigured. Old modules that no kernel package has taken
# over are kept as hard links by its preinst, and its postinst puts them back.
# (Pre-Depends would say the first half, but fails in a single dpkg -i, which is how the first start installs.)
# payload.tar stays as it is: the first start needs the modules before any package is installed, and dpkg takes the same
# files over afterwards.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
ZIP=${1:?usage: split-kernel.sh ZIP KERNEL_DIR RELEASE PACKAGES [PREVIOUS]}
KDIR=${2:?} REL=${3:?} PK=${4:?} PREV=${5:-}
die() { echo "split-kernel: $*" >&2; exit 1; }
one() { [ $# = 1 ] && [ -e "$1" ] || die "expected one of: $*"; echo "$1"; }
ZIP=$(cd "$(dirname "$ZIP")" && pwd)/$(basename "$ZIP")
[ ! -e "$PK" ] || die "$PK exists"
mkdir -p "$PK"
PK=$(cd "$PK" && pwd)
KV=$(basename "$(dirname "$(one "$KDIR"/*/modules.dep)")")
W=$(mktemp -d "${ZIP%/*}/split.XXXXXX")
trap 'rm -rf "$W"' EXIT
Z=$W/z
mkdir "$Z"
unzip -q "$ZIP" -d "$Z"
old=$(one "$Z"/debs/vibeos-device-nura-oneplus-fajita_*.deb)

new=$(sh "$here/kernel-package.sh" "$KDIR/$KV" "$Z/boot.img" "$REL" "$W/k")
if [ -n "$PREV" ]; then
	pkv=$(basename "$(dirname "$(one "$PREV"/*/modules.dep)")")
	[ "$pkv" != "$KV" ] || die "the previous kernel is the new one ($KV)"
	sh "$here/kernel-package.sh" "$PREV/$pkv" "$PREV/boot.img" "$(cat "$PREV/release")" "$W/k" > /dev/null
fi

D=$W/d
dpkg-deb -R "$old" "$D"
diff -r "$KDIR/$KV" "$D/usr/lib/modules/$KV" > /dev/null || die "the device package's modules are not $KDIR/$KV's"
rm -rf "$D/usr/lib/modules/$KV"
rmdir "$D/usr/lib/modules" || die "the device package has other modules, too"
C=$D/DEBIAN
V=$(sed -n 's/^Version: //p' "$C/control")+k$(dpkg-deb -f "$new" Version | sed 's/-[0-9]*$//')
sed -i "s/^Version: .*/Version: $V/; /^Provides: /i Depends: atoll-kernel-$KV" "$C/control"
[ "$(grep -c "^Depends: atoll-kernel-$KV\$" "$C/control")" = 1 ] && [ "$(grep -c '^Depends:' "$C/control")" = 1 ] || die "the device package's control is not as expected"
[ "$(grep -c '^	depmod -a ' "$C/postinst")" = 1 ] && [ "$(sed -n 2p "$C/postinst")" = 'set -e' ] || die "the device package's postinst is not as expected"
[ ! -e "$C/preinst" ] || die "the device package has a preinst already"
printf '#!/bin/sh\nset -e\nK=%s\n' "$KV" > "$C/preinst"
cat >> "$C/preinst" <<'EOF'
# the modules this package had until now and no kernel package has taken over: dpkg is about to remove them
if [ "$1" = upgrade ]; then
	if [ ! -s "/usr/lib/atoll-kernel/$K/info" ]; then
		echo "$DPKG_MAINTSCRIPT_PACKAGE: atoll-kernel-$K has to be there first. Nothing was changed: run the same command again, with that package in it" >&2
		exit 1
	fi
	cd /usr/lib/modules 2> /dev/null || exit 0
	for k in $(dpkg-query -L "$DPKG_MAINTSCRIPT_PACKAGE" | sed -n 's|^/usr/lib/modules/\([^/]*\)/modules\.dep$|\1|p'); do
		[ -s "$k/modules.dep" ] || continue
		rm -rf ".atoll-new-$k"
		cp -al "$k" ".atoll-new-$k"
		rm -rf ".atoll-kept-$k"
		mv ".atoll-new-$k" ".atoll-kept-$k"
	done
	sync
fi
exit 0
EOF
cat > "$W/back" <<'EOF'
# the modules that preinst kept
back() {
	for d in /usr/lib/modules/.atoll-kept-*; do
		[ -d "$d" ] || continue
		k=${d##*/.atoll-kept-}
		mkdir -p "/usr/lib/modules/$k"
		(cd "$d" && find . -type d -exec mkdir -p "/usr/lib/modules/$k/{}" \; &&
			find . ! -type d -exec sh -c 'for f; do [ -e "$0/$f" ] || ln "$f" "$0/$f"; done' "/usr/lib/modules/$k" {} +)
		depmod -a "$k" || true
		sync
		rm -rf "$d"
		echo "kept the modules of $k, which no package has"
	done
}
EOF
sed -i -e "2r $W/back" -e 's/^	depmod -a .*/	back/' "$C/postinst"
[ -e "$C/postrm" ] || printf '#!/bin/sh\nset -e\nexit 0\n' > "$C/postrm"
[ "$(sed -n 2p "$C/postrm")" = 'set -e' ] || die "the device package's postrm is not as expected"
# an unpacking that failed (no space): nothing was removed, or dpkg has put it back
sed -i -e "2r $W/back" "$C/postrm"
sed -i 's/^exit 0$/[ "$1" != abort-upgrade ] || back\nexit 0/' "$C/postrm"
chmod 755 "$C/preinst" "$C/postinst" "$C/postrm"
for s in preinst postinst postrm; do sh -n "$C/$s"; done
[ ! -e "$C/md5sums" ] || die "the device package has md5sums"
dev=vibeos-device-nura-oneplus-fajita_${V}_arm64.deb
sed -i "s/^Installed-Size: .*/Installed-Size: $(du -sk --exclude=DEBIAN "$D" | cut -f1)/" "$C/control"
E0=$(stat -c %Y "$Z/boot.img")
find "$D" -newermt "@$E0" -exec touch -h -d "@$E0" {} +
SOURCE_DATE_EPOCH=$E0 dpkg-deb --root-owner-group -Zzstd -z9 -b "$D" "$PK/$dev" > /dev/null
rm -rf "$D"
cp "$W"/k/*.deb "$PK/"
rm "$old"
cp "$PK"/*.deb "$Z/debs/"

# the sums the installer checks, a line per package in the names' order, and the zip in the converter's order
S=$Z/device-sums.txt
grep -v '^deb ' "$S" > "$W/sums"
(cd "$Z/debs" && for f in *.deb; do echo "deb $f $(sha256sum < "$f" | cut -d' ' -f1)"; done) >> "$W/sums"
cat "$W/sums" > "$S"
find "$Z" -exec touch -h -d "@$E0" {} +
(cd "$Z" && zip -q -0 -r -X "$W/new.zip" META-INF vibeos-lib.sh install.sh nura-device.prop device-sums.txt payload.tar debs boot.img)
[ "$(unzip -Z1 "$W/new.zip" | grep -cv '^debs/')" = "$(unzip -Z1 "$ZIP" | grep -cv '^debs/')" ] || die "the zip has files that the new one has not"
mv "$W/new.zip" "$ZIP"
ls -l "$PK"
