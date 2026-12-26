#!/bin/sh
# The 6T's kernels in packages of their own (atoll/image/kernel-package.sh, split-kernel.sh) and atoll-kernel, which
# writes boot_a: made-up kernels, the real scripts, the real dpkg, and a file in the partition's place.
# Not here: a phone, its bootloader, a real block device, the converter's own package (split-kernel.sh stops if that
# is not as expected; the workflow "Image device zip" runs it).
#
# kernel-packages.sh [PART ...]   install, broken, space, write (all without one). Installs and removes packages.
# space mounts small file systems, so it needs more than a container has by default (CI: "Image device zip").
set -eu
[ -n "${ATOLL_TEST_THROWAWAY:-}" ] && [ "$(id -u)" = 0 ] || { echo "kernel-packages.sh: installs packages and writes to /dev, needs root and ATOLL_TEST_THROWAWAY=1" >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
I=$here/../image
FAILS=0
ok() { echo "  ok: $*"; }
fail() { echo "  FAIL: $*"; FAILS=$((FAILS + 1)); }
# is WHAT GOT WANTED, has WHAT TEXT PART
is() { if [ "$2" = "$3" ]; then ok "$1"; else fail "$1: '$2', not '$3'"; fi; }
has() { case $2 in *"$3"*) ok "$1" ;; *) fail "$1: no '$3' in: $2" ;; esac; }
t=$(mktemp -d)
chmod 755 "$t"
BY=/dev/disk/by-partlabel
[ ! -e $BY/boot_a ] || { echo "kernel-packages.sh: there is a real boot_a here" >&2; exit 2; }
trap 'mountpoint -q /usr/lib/modules && umount /usr/lib/modules; umount "$t/small" 2> /dev/null || true; rm -rf "${t:?}" $BY/boot_a $BY/boot_b /usr/local/bin/uname' EXIT
[ "$(dpkg --print-architecture)" = arm64 ] || dpkg --add-architecture arm64
export DEBIAN_FRONTEND=noninteractive
DEV=vibeos-device-nura-oneplus-fajita
O=7.4.0-rc2-t-gold N=7.4.0-rc2-t-gnew H=7.4.0-rc2-t-ghand

# kernel DIR KVER SEED: made-up modules in DIR/KVER and DIR/boot.img
kernel() {
	mkdir -p "$1/$2/kernel/drivers"
	for i in $(seq 300); do echo "$2 module $i $3" > "$1/$2/kernel/drivers/m$i.ko.zst"; done
	head -c 3000000 /dev/urandom > "$1/$2/kernel/drivers/big.ko.zst"
	for i in $(seq 301); do echo "kernel/drivers/m$i.ko.zst:"; done > "$1/$2/modules.dep"
	python3 -I - "$1/boot.img" "$2" "$3" <<'PY'
import gzip, struct, sys
k = gzip.compress(b'\0' * 5000 + b'Linux version %s (x@y) #1 %s\n' % (sys.argv[2].encode(), sys.argv[3].encode())) + b'DTB' * 900
h = b'ANDROID!' + struct.pack('<8I', len(k), 0, 0, 0, 0, 0, 0, 4096)
open(sys.argv[1], 'wb').write(h.ljust(4096, b'\0') + k.ljust(-(-len(k) // 4096) * 4096, b'\0'))
PY
}
kernel "$t/o" $O 1; kernel "$t/n" $N 1; kernel "$t/h" $H 1; kernel "$t/h2" $H 2
echo fajita-7.4.0-rc2-3 > "$t/o/release"
# conv DIR KVER VERSION: the zip as nura-to-vibeos makes it, with the kernel of DIR
conv() {
	z=$t/conv; rm -rf "$z" "$t/p"; mkdir -p "$z/debs" "$z/META-INF" "$t/p/DEBIAN" "$t/p/usr/lib/modules" "$t/p/usr/lib/firmware"
	cp -a "$1/$2" "$t/p/usr/lib/modules/"
	echo "firmware $3" > "$t/p/usr/lib/firmware/atoll-test.fw"
	printf 'Package: %s\nVersion: %s\nArchitecture: arm64\nMaintainer: x <x@example.org>\nProvides: vibeos-device\nConflicts: vibeos-device\nDescription: x\n' $DEV "$3" > "$t/p/DEBIAN/control"
	printf '#!/bin/sh\nset -e\nif [ "$1" = configure ]; then\n\tdepmod -a %s || true\nfi\nexit 0\n' "$2" > "$t/p/DEBIAN/postinst"
	chmod 755 "$t/p/DEBIAN/postinst"
	dpkg-deb --root-owner-group -b "$t/p" "$z/debs/${DEV}_$3_arm64.deb" > /dev/null
	tar -C "$t/p" -cf "$z/payload.tar" usr
	cp "$1/boot.img" "$z/"
	for f in vibeos-lib.sh install.sh nura-device.prop META-INF/x; do echo x > "$z/$f"; done
	printf 'payload 1 x\nbootimg 1 x\ndeb gone 1\n' > "$z/device-sums.txt"
	rm -f "$4"
	(cd "$z" && zip -q -0 -r -X "$4" META-INF vibeos-lib.sh install.sh nura-device.prop device-sums.txt payload.tar debs boot.img)
	cp "$z"/debs/*.deb "$t/last.deb"
}
conv "$t/o" $O 1.0-6 "$t/old.zip"; mv "$t/last.deb" "$t/today.deb"
conv "$t/n" $N 1.0-6 "$t/new.zip"
sh "$I/split-kernel.sh" "$t/new.zip" "$t/n" fajita-7.4.0-rc2-4 "$t/pk" "$t/o" > /dev/null
dev=$(ls "$t"/pk/$DEV*) kn=$(ls "$t"/pk/atoll-kernel-$N*) ko=$(ls "$t"/pk/atoll-kernel-$O*)
kh=$(sh "$I/kernel-package.sh" "$t/h/$H" "$t/h/boot.img" fajita-7.4.0-rc2-4 "$t/kh")

mods() { r=; for k in $O $N $H; do case $k in "$O") s=$t/o ;; "$N") s=$t/n ;; *) s=$t/h ;; esac
	if diff -r "$s/$k/kernel" "/usr/lib/modules/$k/kernel" > /dev/null 2>&1; then r="$r ${k##*-g}"; elif [ -e "/usr/lib/modules/$k" ]; then r="$r ${k##*-g}(damaged)"; fi; done; echo "${r# }"; }
state() { dpkg-query -W -f '${Package} ${db:Status-Status}\n' "$DEV" 'atoll-kernel-*' 2> /dev/null | grep -v not-installed | sed 's/.*-g\([a-z]*\) /\1 /; s/^vibeos[^ ]*/device/' | tr '\n' ',' ; }
reset() {
	rm -f $BY/boot_a $BY/boot_b /usr/local/bin/uname
	dpkg --force-all -P $DEV atoll-kernel-$O atoll-kernel-$N atoll-kernel-$H > /dev/null 2>&1 || true
	rm -rf /usr/lib/modules/*-t-g* /usr/lib/modules/.atoll-* /var/lib/atoll-kernel
	mkdir -p /usr/lib/modules
	[ -z "$(state)" ] || fail "the packages do not go: $(state)"
}
running() { printf '#!/bin/sh\n[ "$*" = -r ] && echo %s || exec /usr/bin/uname "$@"\n' "$1" > /usr/local/bin/uname; chmod 755 /usr/local/bin/uname; }
part() { mkdir -p $BY; head -c 8388608 /dev/zero | tr '\0' '\377' > "$BY/$1"; dd if="$2" of="$BY/$1" conv=notrunc status=none; }
psum() { sha256sum < "$BY/${1:-boot_a}"; }

install_() {
	echo "the zip"
	is "its files, in the converter's order" "$(unzip -Z1 "$t/new.zip" | sed 's|debs/..*|debs/x|' | uniq | tr '\n' ' ')" \
		"$(unzip -Z1 "$t/old.zip" | sed 's|debs/..*|debs/x|' | uniq | tr '\n' ' ')"
	mkdir "$t/u"; (cd "$t/u" && unzip -q "$t/new.zip")
	is "the payload is untouched" "$(sha256sum < "$t/u/payload.tar")" "$(sha256sum < "$t/conv/payload.tar")"
	is "the sums name each package once, with its sha256" "$(grep '^deb ' "$t/u/device-sums.txt")" "$(cd "$t/u/debs"; for f in *; do echo "deb $f $(sha256sum < "$f" | cut -d' ' -f1)"; done)"
	is "three packages, the device's without modules" "$(ls "$t/u/debs" | wc -l) $(dpkg-deb -c "$dev" | grep -c lib/modules || true)" "3 0"
	if dpkg --compare-versions "$(dpkg-deb -f "$dev" Version)" gt 1.0-6; then ok "the device package counts as newer"; else fail "the device package is not newer"; fi

	echo "a first install: the payload in the root, then one dpkg -i as vibeos-device-setup does"
	reset
	tar -C / --keep-directory-symlink -xf "$t/u/payload.tar"
	(cd "$t/u/debs" && dpkg --force-confdef --force-confold --force-hold -i ./*.deb > "$t/log" 2>&1) || fail "dpkg -i: $(tail -n 5 "$t/log")"
	is "all installed" "$(state)" "new installed,old installed,device installed,"
	is "both kernels' modules" "$(mods)" "old new"
	is "nothing is left over" "$(ls -A /usr/lib/modules | grep atoll- || true)" ""

	echo "from today's device package to the packages, in every order"
	for order in "$ko $kn $dev" "$kn $ko $dev" "$dev $kn $ko" "$dev $ko $kn"; do
		reset; dpkg -i "$t/today.deb" > "$t/log" 2>&1
		is "before: one kernel" "$(mods)" old
		case $order in "$dev"*)
			if dpkg -i $order > "$t/log" 2>&1; then fail "the device package goes before its kernel"; else has "the device package first: it waits for its kernel" "$(cat "$t/log")" "Nothing was changed"; fi
			is "  and the old one stays" "$(mods) $(dpkg-query -W -f '${Version}' $DEV)" "old new 1.0-6"
		esac
		dpkg -i $order > "$t/log" 2>&1 || fail "dpkg -i: $(tail -n 5 "$t/log")"
		is "$(for f in $order; do basename "$f" | sed 's/_.*//; s/.*-g/kernel /; s/^vibeos.*/device/'; done | tr '\n' ',') both kernels" "$(mods) $(state)" "old new new installed,old installed,device installed,"
		is "nothing is left over" "$(ls -A /usr/lib/modules | grep atoll- || true)" ""
	done
	echo "without a package for the old kernel"
	reset; dpkg -i "$t/today.deb" > "$t/log" 2>&1
	dpkg -i "$kn" "$dev" > "$t/log" 2>&1 || fail "dpkg -i: $(tail -n 5 "$t/log")"
	is "its modules stay all the same" "$(mods)" "old new"
	dpkg -i "$ko" > "$t/log" 2>&1 || fail "its package later: $(tail -n 5 "$t/log")"
	is "its package can come later" "$(mods) $(state)" "old new new installed,old installed,device installed,"
	echo "the device package alone"
	reset; dpkg -i "$t/today.deb" > "$t/log" 2>&1
	if dpkg -i "$dev" > "$t/log" 2>&1; then fail "it installs without its kernel"; else ok "it says that its kernel is missing"; fi
	is "nothing was changed" "$(mods) $(state) $(ls -A /usr/lib/modules | grep atoll- || true)" "old device installed, "
	dpkg -i "$kn" "$dev" > "$t/log" 2>&1 || true
	is "with the kernel's package it goes" "$(mods) $(state)" "old new new installed,device installed,"

	echo "the way back, and removing"
	reset; dpkg -i "$t/today.deb" > "$t/log" 2>&1; dpkg -i "$ko" "$kn" "$dev" > "$t/log" 2>&1
	part boot_a "$t/o/boot.img"; running $O
	if dpkg -r atoll-kernel-$O > "$t/log" 2>&1; then fail "the running kernel can be removed"; else has "the running kernel stays" "$(cat "$t/log")" "is running"; fi
	running $N
	if dpkg -r atoll-kernel-$O > "$t/log" 2>&1; then fail "boot_a's kernel can be removed"; else has "boot_a's kernel stays" "$(cat "$t/log")" "boot_a holds this kernel"; fi
	is "with its modules" "$(mods) $(state)" "old new new installed,old installed,device installed,"
	part boot_a "$t/n/boot.img"
	dpkg -r atoll-kernel-$O > "$t/log" 2>&1 || fail "the old kernel cannot be removed: $(cat "$t/log")"
	is "a kernel nothing needs goes, whole" "$(mods) $(ls -d /usr/lib/modules/$O 2> /dev/null)" "new "
	running x; rm $BY/boot_a
	if dpkg -r atoll-kernel-$N > "$t/log" 2>&1; then fail "the device's kernel can be removed"; else ok "the kernel the device package needs stays"; fi
	dpkg -i "$ko" > "$t/log" 2>&1; dpkg --force-downgrade -i "$t/today.deb" > "$t/log" 2>&1 || true
	has "the old device package again: the old modules are there" "$(mods)" "old"

	echo "modules that were copied by hand, their kernel in boot_a"
	reset; dpkg -i "$t/today.deb" > "$t/log" 2>&1
	cp -a "$t/h/$H" /usr/lib/modules/; part boot_a "$t/h/boot.img"; part boot_b "$t/o/boot.img"; running $H
	a=$(psum) b=$(psum boot_b)
	dpkg -i "$ko" "$kn" "$dev" > "$t/log" 2>&1 || fail "dpkg -i: $(tail -n 5 "$t/log")"
	is "they stay, and the packages' beside them" "$(mods)" "old new hand"
	dpkg -i "$kh" > "$t/log" 2>&1 || fail "the package of the same build: $(tail -n 5 "$t/log")"
	is "a package of the very same build takes them over" "$(mods) $(dpkg-query -S /usr/lib/modules/$H/modules.dep | cut -d: -f1)" "old new hand atoll-kernel-$H"
	reset; cp -a "$t/h/$H" /usr/lib/modules/; part boot_a "$t/h/boot.img"; part boot_b "$t/o/boot.img"
	k2=$(sh "$I/kernel-package.sh" "$t/h2/$H" "$t/h2/boot.img" fajita-7.4.0-rc2-5 "$t/kh2")
	if dpkg -i "$k2" > "$t/log" 2>&1; then fail "another build overwrites them"; else has "a package of another build with that name is refused" "$(cat "$t/log")" "another build"; fi
	is "they are as before" "$(mods)" hand
	is "boot_a is untouched" "$(psum)" "$a"; is "boot_b is untouched" "$(psum boot_b)" "$b"
	reset; rm -f /usr/local/bin/uname

	echo "the builder"
	if sh "$I/kernel-package.sh" "$t/o/$O" "$t/n/boot.img" fajita-7.4.0-rc2-3 "$t/bad" > "$t/log" 2>&1; then fail "takes another kernel's boot image"; else has "refuses another kernel's boot image" "$(cat "$t/log")" "the modules are for"; fi
	v=$(for r in fajita-7.4.0-rc2-3 fajita-7.4.0-rc2-10 fajita-7.4.0-rc3-1 fajita-7.4.0-1 fajita-7.4.1-1; do
		sh "$I/kernel-package.sh" "$t/o/$O" "$t/o/boot.img" $r "$t/v" | sed 's/.*_\(.*\)_arm64.deb/\1/'; done)
	p=; bad=; for x in $v; do [ -z "$p" ] || dpkg --compare-versions "$x" gt "$p" || bad="$bad $x"; p=$x; done
	is "each release's version is higher than the last one's" "$bad" ""
}

# whole DIR: every one of the old kernel's modules is in DIR as it was, and the list of them (dpkg's own .dpkg-new may be, too)
whole() { [ -s "$1/modules.dep" ] && (cd "$t/o/$O" && find kernel -type f -exec sha256sum {} +) | (cd "$1" && sha256sum --quiet -c) > /dev/null 2>&1; }

broken() {
	echo "dpkg cut off while it removes the old modules: a whole kept copy, half a folder, the list still there"
	reset; dpkg -i "$t/today.deb" > "$t/log" 2>&1
	cp -al /usr/lib/modules/$O /usr/lib/modules/.atoll-kept-$O
	rm /usr/lib/modules/$O/kernel/drivers/m[1-3]*
	dpkg --unpack "$kn" > "$t/log" 2>&1; cp -al /usr/lib/modules "$t/cut"
	dpkg --configure -a > "$t/log" 2>&1 || true
	if whole /usr/lib/modules/$O; then ok "dpkg --configure -a brings them back"; else fail "dpkg --configure -a leaves half a folder"; fi
	rm -rf /usr/lib/modules/$O; cp -al "$t/cut/$O" "$t/cut/.atoll-kept-$O" /usr/lib/modules/
	dpkg -i "$dev" > "$t/log" 2>&1 || fail "dpkg -i: $(tail -n 5 "$t/log")"
	if whole /usr/lib/modules/$O; then ok "so does the installation, run again"; else fail "the installation, run again, lost them"; fi

	echo "dpkg killed at any moment"
	for order in "$ko $kn $dev" "$kn $dev"; do
		reset; dpkg -i "$t/today.deb" > "$t/log" 2>&1
		took=100000
		for i in 1 2 3; do # the first one is slow
			reset; dpkg -i "$t/today.deb" > "$t/log" 2>&1
			a=$(date +%s%N); dpkg -i $order > "$t/log" 2>&1; a=$((($(date +%s%N) - a) / 1000000)); [ $a -ge $took ] || took=$a
		done
		case $order in "$ko"*) what="all three packages" all="new installed,old installed,device installed," ;; *) what="no package for the old kernel" all="new installed,device installed," ;; esac
		lost= kept=0 stuck= cut=0 M=24
		for i in $(seq $M); do
			reset; dpkg -i "$t/today.deb" > "$t/log" 2>&1
			setsid dpkg -i $order > "$t/log" 2>&1 &
			sleep "$(awk "BEGIN { print $took * $i / ($M + 1) / 1000 }")"
			kill -9 -$! 2> /dev/null && cut=$((cut + 1)) || true
			wait $! 2> /dev/null || true
			if whole /usr/lib/modules/$O; then :; elif whole "/usr/lib/modules/.atoll-kept-$O"; then kept=$((kept + 1)); else lost="$lost $i"; fi
			dpkg --configure -a > "$t/log" 2>&1 || true
			whole /usr/lib/modules/$O || lost="$lost $i(configured)"
			dpkg -i $order > "$t/log" 2>&1 || true
			[ "$(mods) $(state) $(ls -A /usr/lib/modules | grep atoll- || true)" = "old new $all " ] || stuck="$stuck $i"
		done
		if [ $cut -ge $((M / 2)) ]; then ok "$what: killed $cut times"; else fail "$what: only $cut of $M were cut"; fi
		is "$what: the old kernel's modules were never lost" "$lost" ""
		case $order in "$kn"*) echo "  (in $kept of them they were in the kept copy until dpkg went on)" ;; *) is "$what: nor out of their place" $kept 0 ;; esac
		is "$what: the same dpkg -i again completes it" "$stuck" ""
	done
	reset
}

space() {
	echo "too little space"
	reset; dpkg -i "$t/today.deb" > "$t/log" 2>&1
	mkdir -p "$t/small"
	if ! mount -t tmpfs -o size=30m tmpfs "$t/small" 2> "$t/log"; then
		fail "cannot mount a small file system: $(cat "$t/log")"; reset; return 0
	fi
	cp -a /usr/lib/modules/*-t-g* "$t/small/"
	# df asks for /usr: the small file system answers. The files go to the big one, so nothing is unpacked if it works
	printf '#!/bin/sh\nexec /usr/bin/df -Pk %s\n' "$t/small" > /usr/local/bin/df; chmod 755 /usr/local/bin/df
	if dpkg -i "$kn" > "$t/log" 2>&1; then fail "it installs"; else has "the kernel package says so" "$(cat "$t/log")" "MiB of free space"; fi
	is "nothing was changed" "$(mods) $(state)" "old device installed,"
	rm /usr/local/bin/df
	# the disk full in the middle: /usr/lib/modules is the small one, and what df said before was wrong
	umount "$t/small"
	mount -t tmpfs -o size=8m tmpfs "$t/small"; cp -a /usr/lib/modules/*-t-g* "$t/small/"; mount --bind "$t/small" /usr/lib/modules
	head -c 3500000 /dev/zero > /usr/lib/modules/fill
	if dpkg -i "$kn" "$dev" > "$t/log" 2>&1; then fail "it installs on a full disk"; else has "dpkg fails on a full disk" "$(cat "$t/log")" "No space left"; fi
	case " $(mods) " in *" old "*) ok "the old modules are there" ;; *) fail "the old modules are gone: $(mods), $(ls -A /usr/lib/modules)" ;; esac
	rm -f /usr/lib/modules/fill
	mount -o remount,size=40m /usr/lib/modules
	dpkg -i "$ko" "$kn" "$dev" > "$t/log" 2>&1 || true
	is "with space, the same command completes it" "$(mods) $(state)" "old new new installed,old installed,device installed,"
	umount /usr/lib/modules; umount "$t/small"
	reset
}

write_() {
	echo "atoll-kernel writes boot_a"
	reset; dpkg -i "$ko" "$kn" > "$t/log" 2>&1
	sed -e "s|^COMPAT=.*|COMPAT=$t/compatible|; s|^CMDLINE=.*|CMDLINE=$t/cmdline|" "$here/../kernel/atoll-kernel" > "$t/ak"; chmod 755 "$t/ak"
	good() { printf 'oneplus,fajita\0qcom,sdm845\0' > "$t/compatible"; echo 'x=1 androidboot.slot_suffix=_a quiet' > "$t/cmdline"; rm -rf /var/lib/atoll-kernel; part boot_a "$t/o/boot.img"; part boot_b "$t/h/boot.img"; }
	good; b=$(psum boot_b)
	# refused WHAT KERNEL PART_OF_THE_MESSAGE: exits 1, says why, boot_a as before
	refused() { a=$(psum); if m=$("$t/ak" write "$2" 2>&1); then fail "$1: done"; else has "$1: refused" "$m" "$3"; fi; has "  and says that nothing changed" "$m" "Nothing was changed"; is "  and so it is" "$(psum)" "$a"; }
	holds() { [ "$(head -c "$(stat -c %s "$1")" $BY/boot_a | sha256sum)" = "$(sha256sum < "$1")" ] && echo yes || echo no; }

	m=$("$t/ak" write $N 2>&1) || fail "write: $m"
	is "the new kernel is in boot_a" "$(holds "$t/n/boot.img")" yes
	has "it names the way back" "$m" "back: sudo atoll-kernel write $O"
	is "no copy: a package has the old image" "$(ls /var/lib/atoll-kernel)" lock
	a=$(psum); has "once more: nothing to do" "$("$t/ak" write $N 2>&1)" "Nothing to do"; is "  and nothing done" "$(psum)" "$a"
	"$t/ak" write $O > /dev/null 2>&1 || fail "the way back"
	is "the way back" "$(holds "$t/o/boot.img")" yes
	has "list: what boot_a holds" "$("$t/ak" list)" "$O (in boot_a)"

	good; part boot_a "$t/h/boot.img"; was=$(psum)
	m=$("$t/ak" list); has "list: a kernel in boot_a that no package has" "$m" "boot_a: $H (no installed package has this image)"
	m=$("$t/ak" write $N 2>&1) || fail "write over an image no package has: $m"
	s=$(ls /var/lib/atoll-kernel/boot_a-*.img)
	is "that image is saved first, the whole partition" "$(sha256sum < "$s")" "$was"
	refused "back to it without its modules" "$s" "modules of $H are not installed"
	cp -a "$t/h/$H" /usr/lib/modules/
	"$t/ak" write "$s" > /dev/null 2>&1 || fail "back to the saved image"
	is "back to the saved image, byte for byte" "$(psum)" "$was"
	"$t/ak" write $N > /dev/null 2>&1; is "saved once only" "$(ls /var/lib/atoll-kernel/*.img | wc -l)" 1
	echo x >> "$s"; refused "a damaged saved image" "$s" "damaged"

	echo "from a kernel copied by hand to a packaged one, and back (a phone with a trial kernel, from start to end)"
	reset; dpkg -i "$t/today.deb" > "$t/log" 2>&1; good
	cp -a "$t/h/$H" /usr/lib/modules/; part boot_a "$t/h/boot.img"; running $H; was=$(psum)
	dpkg -i "$ko" "$kn" "$dev" > "$t/log" 2>&1 || fail "dpkg -i: $(tail -n 5 "$t/log")"
	is "after the packages: its modules and boot_a as before" "$(mods) $(psum)" "old new hand $was"
	m=$("$t/ak" write $N 2>&1) || fail "write: $m"
	is "the packaged kernel is in boot_a" "$(holds "$t/n/boot.img")" yes
	s=$(ls /var/lib/atoll-kernel/boot_a-*.img)
	has "it names the saved image as the way back" "$m" "back: sudo atoll-kernel write $s"
	is "the saved image is what boot_a held" "$(sha256sum < "$s")" "$was"
	running $N; m=$("$t/ak" write "$s" 2>&1) || fail "back: $m"
	is "back: boot_a byte for byte, all modules in place" "$(mods) $(psum)" "old new hand $was"
	reset; dpkg -i "$ko" "$kn" > "$t/log" 2>&1

	good; i=/usr/lib/atoll-kernel/$N
	cp "$i/boot.img" "$t/keep"; printf X | dd of="$i/boot.img" bs=1 seek=9000 conv=notrunc status=none
	refused "a wrong checksum" $N damaged
	head -c 4096 "$t/keep" > "$i/boot.img"; refused "an image cut short" $N damaged
	cp "$t/keep" "$i/boot.img"
	cp "$i/info" "$t/info"
	cp "$t/h/boot.img" "$i/boot.img"; sed -i "s/^sha256=.*/sha256=$(sha256sum < "$t/h/boot.img" | cut -d' ' -f1)/; s/^size=.*/size=$(stat -c %s "$t/h/boot.img")/" "$i/info"
	refused "an image with another kernel" $N "not $N"
	cp "$t/keep" "$i/boot.img"; cp "$t/info" "$i/info"
	printf 'oneplus,enchilada\0qcom,sdm845\0' > "$t/compatible"; refused "another phone" $N "this device is not one"
	rm "$t/compatible"; refused "no device tree" $N "this device is not one"
	good; echo 'androidboot.slot_suffix=_b' > "$t/cmdline"; refused "slot b" $N "slot a"
	good; mv /usr/lib/modules/$N "$t/away"; refused "no modules" $N "modules of $N are not installed"; mv "$t/away" /usr/lib/modules/$N
	good; head -c 5000 "$t/o/boot.img" > $BY/boot_a; refused "a partition too small" $N "does not fit"
	good; rm $BY/boot_a; if m=$("$t/ak" write $N 2>&1); then fail "no boot_a"; else has "no boot_a: refused" "$m" "no partition"; fi
	is "  and none was made" "$(ls $BY)" boot_b
	good; refused "an unknown kernel" 1.2.3 "no package"; refused "a path" ../../etc/passwd "neither"
	good; if m=$(setpriv --reuid 65534 --clear-groups "$t/ak" write $N 2>&1); then fail "without root"; else has "without root: refused" "$m" root; fi
	good; part boot_a "$t/h/boot.img"
	printf '#!/bin/sh\necho x\necho "/ 1 1 9000 1 /"\n' > "$t/df"; mkdir -p "$t/bin"; mv "$t/df" "$t/bin/df"; chmod 755 "$t/bin/df"
	(PATH=$t/bin:$PATH; export PATH; refused "no space for the copy" $N "no space"; exit $FAILS) || FAILS=$?
	rm "$t/bin/df"

	echo "boot_a does not take what is written"
	# dd stands for a storage that spoils the first N writes
	cat > "$t/bin/dd" <<EOF
#!/bin/sh
/usr/bin/dd "\$@" || exit 1
n=\$(cat $t/spoil); [ "\$n" -gt 0 ] || exit 0
echo \$((n - 1)) > $t/spoil
printf SPOILT | /usr/bin/dd of=$BY/boot_a bs=1 seek=5000 conv=notrunc status=none
EOF
	chmod 755 "$t/bin/dd"
	good; a=$(psum); echo 1 > "$t/spoil"
	if m=$(PATH=$t/bin:$PATH "$t/ak" write $N 2>&1); then fail "a bad write counts as good"; else has "the old image is put back" "$m" "The kernel was NOT changed"; fi
	is "  and it is, up to the images' length" "$(holds "$t/o/boot.img")" yes
	good; part boot_a "$t/h/boot.img"; a=$(psum); echo 1 > "$t/spoil"
	PATH=$t/bin:$PATH "$t/ak" write $N > /dev/null 2>&1 && fail "a bad write counts as good"
	is "the same with the saved copy, byte for byte" "$(psum)" "$a"
	good; echo 2 > "$t/spoil"
	if m=$(PATH=$t/bin:$PATH "$t/ak" write $N 2>&1); then fail "two bad writes count as good"; else has "both writes bad: says not to restart" "$m" "Do not restart"; fi
	is "boot_b is untouched by all of it" "$(psum boot_b)" "$b"
	reset
}

[ $# != 0 ] || set -- install broken space write
for part_ in "$@"; do case $part_ in install) install_ ;; broken) broken ;; space) space ;; write) write_ ;; *) echo "no part $part_" >&2; exit 2 ;; esac; done
[ $FAILS = 0 ] || { echo "$FAILS failed"; exit 1; }
echo "all passed"
