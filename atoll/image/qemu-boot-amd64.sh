#!/bin/sh
# qemu-boot-amd64.sh SYSTEM.img OUTDIR: boot a COPY of a desktop image in qemu-system-x86_64 (machine pc, TCG, no GPU
# acceleration) and keep its journal. A smoke test of the desktop image: systemd comes up, GDM starts and logs "user"
# in, the Atoll session's shell starts, and the shell's extension says what it runs.
#   - the copy gets the kernel and the initramfs out of the image (linux-image-amd64 is in it)
#   - qemu runs BOOT_WAIT seconds (default 600), then gets a power-down request; journald syncs every 15 s in the
#     copy, so the journal read off it is complete
# OUTDIR (new) keeps the copy (qemu.img), console.txt, journal.txt and a summary in result.txt. Needs
# qemu-system-x86_64, e2fsprogs (debugfs, fuse2fs) and journalctl.
set -eu
SYS=${1:?SYSTEM.img} OUT=${2:?OUTDIR}
WAIT=${BOOT_WAIT:-600}
[ ! -e "$OUT" ] || { echo "$OUT exists" >&2; exit 1; }
command -v qemu-system-x86_64 > /dev/null || { echo "needs qemu-system-x86_64" >&2; exit 1; }
for c in debugfs e2fsck resize2fs journalctl; do command -v $c > /dev/null || { echo "needs $c" >&2; exit 1; }; done
mkdir -p "$OUT/mnt"; OUT=$(cd "$OUT" && pwd); M=$OUT/mnt; IMG=$OUT/qemu.img
cleanup() {
	umount "$M" 2>/dev/null || true
	fusermount3 -u "$M" 2>/dev/null || fusermount -u "$M" 2>/dev/null || true
}
trap cleanup EXIT
cp --sparse=always "$SYS" "$IMG"
e2fsck -fy "$IMG" > "$OUT/e2fsck.txt" 2>&1 || [ $? -le 1 ]
truncate -s 16G "$IMG"; resize2fs "$IMG" > /dev/null 2>&1
# the file system is checked once more after the resize: a boot that writes to it must not find it damaged
e2fsck -fy "$IMG" >> "$OUT/e2fsck.txt" 2>&1 || [ $? -le 1 ]

# 1. the kernel and the initramfs out of the image (debugfs reads the file system directly: no mount, no privilege)
K=$(debugfs -R "ls /boot" "$IMG" 2>/dev/null | grep -oE 'vmlinuz-[0-9][^ ]*' | tail -n 1 || true)
I=$(debugfs -R "ls /boot" "$IMG" 2>/dev/null | grep -oE 'initrd\.img-[0-9][^ ]*' | tail -n 1 || true)
if [ -z "$K" ] || [ -z "$I" ]; then
	echo "no kernel in the image (vmlinuz/initrd.img)" >&2
	exit 1
fi
(cd "$OUT" && debugfs -R "dump /boot/$K vmlinuz" "$IMG" > /dev/null 2>&1)
(cd "$OUT" && debugfs -R "dump /boot/$I initrd.img" "$IMG" > /dev/null 2>&1)
[ -s "$OUT/vmlinuz" ] && [ -s "$OUT/initrd.img" ] || { echo "could not read the kernel out of the image" >&2; exit 1; }
echo "kernel: $K" > "$OUT/result.txt"

# 2. boot, wait, power down
QMP=$OUT/qmp.sock
qemu-system-x86_64 -machine pc -cpu max -smp 4 -m 4096 -display none -serial "file:$OUT/console.txt" \
	-kernel "$OUT/vmlinuz" -initrd "$OUT/initrd.img" -append "root=LABEL=atoll-desktop rw console=ttyS0" \
	-drive if=none,file="$IMG",format=raw,id=hd -device virtio-blk-pci,drive=hd \
	-netdev user,id=n -device virtio-net-pci,netdev=n -device virtio-gpu-pci \
	-device qemu-xhci -device usb-kbd -device usb-tablet -qmp "unix:$QMP,server=on,wait=off" &
Q=$!
s=$(date +%s)
while kill -0 $Q 2>/dev/null && [ $(( $(date +%s) - s )) -lt "$WAIT" ]; do sleep 5; done
if kill -0 $Q 2>/dev/null; then
	python3 -I - "$QMP" <<'EOF'
import json, socket, sys
s = socket.socket(socket.AF_UNIX); s.connect(sys.argv[1]); f = s.makefile("rw")
f.readline()
for c in ({"execute": "qmp_capabilities"}, {"execute": "system_powerdown"}):
    f.write(json.dumps(c) + "\n"); f.flush(); f.readline()
EOF
	t=$(date +%s)
	while kill -0 $Q 2>/dev/null && [ $(( $(date +%s) - t )) -lt 120 ]; do sleep 5; done
	kill -0 $Q 2>/dev/null && { echo "no power-down in 120 s: qemu stopped" >> "$OUT/result.txt"; kill $Q; }
fi
wait $Q 2>/dev/null || true
echo "ran $(( $(date +%s) - s )) s" >> "$OUT/result.txt"

# 3. the journal out of the copy: the journal's files are read with debugfs, which needs no privilege. rdump puts
#    them into a directory of the source's name, so the machine id's directory is one level deeper
mkdir -p "$OUT/journal"
debugfs -R "rdump /var/log/journal $OUT/journal" "$IMG" > "$OUT/debugfs.txt" 2>&1 || true
J=$OUT/journal.txt
journalctl --directory="$OUT/journal/journal" -o short-monotonic --no-pager > "$J" 2>&1 || true
cleanup
for p in 'Reached target graphical.target' 'Started gdm.service' 'Started org.gnome.Shell@atoll.service' \
	'Atoll: [0-9]+ of [0-9]+ parts running' 'Atoll: [0-9]+ of [0-9]+ parts skipped' \
	'core dumped|SIGSEGV|segfault'; do
	printf '%-75s %s\n' "$p" "$(grep -c -E "$p" "$J" || true)" >> "$OUT/result.txt"
done
cat "$OUT/result.txt"
