#!/bin/bash
# apollon-boot.sh BOOTIMG BUSYBOX.deb: the Mi 10T Pro's boot image in QEMU's arm64 machine. What runs is the kernel's
# general part and VibeOS's initramfs: it finds the root on a partition named linux and starts its init, and without
# such a partition it says so. image/nura/test/qemu-boot.sh does the same for the other phones; it needs root for its
# loop devices and a disk this kernel has no driver for. No root needed here.
# Needs python3, qemu-system-aarch64, e2fsprogs, gdisk, dpkg-deb.
set -euo pipefail
export PATH=$PATH:/usr/sbin:/sbin
BOOT=$(realpath "$1") BB=$(realpath "$2") LIB=$(cd "$(dirname "$0")/../../image/nura/lib" && pwd)
W=$(mktemp -d); trap 'rm -rf "$W"' EXIT; cd "$W"
python3 -I - "$BOOT" "$LIB" <<'P'
import sys
sys.path.insert(0, sys.argv[2]); sys.dont_write_bytecode = True
import bootimg
h = bootimg.parse(open(sys.argv[1], 'rb').read())
assert h['kernel'][:4] == b'\x1f\x20\x03\xd5', 'the first word is not the nop this bootloader needs'
assert h['kernel'][56:60] == b'ARM\x64' and h['dtb'][:4] == b'\xd0\x0d\xfe\xed'
for name in ('kernel', 'ramdisk', 'cmdline'):
    open(name, 'wb').write(h[name])
P
dpkg-deb --fsys-tarfile "$BB" | tar -x ./usr/bin/busybox
mkdir -p s/usr/{bin,lib,sbin} s/etc/vibeos s/{proc,sys,dev,run,tmp}
ln -s usr/bin s/bin; ln -s usr/lib s/lib; ln -s usr/sbin s/sbin
cp usr/bin/busybox s/usr/bin/; echo 'VERSION=test' > s/etc/vibeos/system-image
cat > s/usr/sbin/init <<'I'
#!/bin/busybox sh
/bin/busybox --install -s /bin
echo "=== ROOT REACHED: pid $$, $(grep ' / ' /proc/mounts | head -n1)"
echo "=== NULL $(ls -l /dev/null)"
poweroff -f
I
chmod 755 s/usr/sbin/init
mke2fs -q -t ext4 -L vibeos -d s -E root_owner=0:0 root.img 100M
for name in linux other; do
	truncate -s 160M $name.img
	sgdisk -n 1:2048:4095 -c 1:boot -n 2:4096:+110M -c 2:$name $name.img > /dev/null
	dd if=root.img of=$name.img bs=1M seek=2 conv=notrunc status=none
done
# the second disk's root carries the label too: only the partition's name differs, so take the label off
dd if=/dev/zero of=other.img bs=1 seek=$((2 * 1048576 + 1024 + 120)) count=16 conv=notrunc status=none
run() {
	timeout "$2" qemu-system-aarch64 -M virt,gic-version=3 -cpu max -smp 2 -m 1536 -nographic -no-reboot -nic none \
		-kernel kernel -initrd ramdisk -append "$(tr -d '\0' < cmdline) console=ttyAMA0 loglevel=6" \
		-drive if=none,file="$1.img",format=raw,id=d0 -device virtio-blk-pci,drive=d0 < /dev/null > "$1.log" 2>&1 || true
}
run linux 100 & run other 100 & wait
rc=0
check() { if grep -a -q "$2" "$1.log"; then echo "  ok: $3"; else echo "  FAIL: $3"; tail -n 25 "$1.log"; rc=1; fi; }
check linux '=== ROOT REACHED: pid 1, /dev/vda2 / ext4 ro' "the root on the partition linux starts, read-only"
check linux '=== NULL crw-rw-rw-' "every user may open /dev/null before udev runs"
check other 'no VibeOS root' "without such a partition the phone says so"
exit $rc
