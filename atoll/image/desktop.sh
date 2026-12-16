#!/bin/sh
# desktop.sh OUT: an amd64 system image of Atoll for a computer, booted as a desktop.
#
#   sudo atoll/image/desktop.sh OUT
#
# OUT (new) gets rootfs.img (a raw ext4 image of the root file system) and logs/desktop-*.log.
#
# The image is Debian sid for amd64 with Atoll's own packages from Atoll's apt archive (the amd64 ones: the session,
# the extension, the apps, the branding, atoll-mobile-shell with GNOME Shell Mobile and mutter-mobile in
# /opt/gnome-mobile, as on the phone). VibeOS's own packages are not in it: VibeOS's apt archive is arm64 only
# (Architectures: arm64 in its Release), so an amd64 image cannot carry libvibeos, VibeOS's mutter 51.0-3+gp1 or
# WebKitGTK +neo. What VibeOS's shell extension is, is the tree's extension/ directory: the same JS, the same
# architecture-free, installed here as shell@vibeos (as atoll/sim and the tests do). VibeOS's apps are not in it
# either; Atoll's own apps (atoll-apps) are the ones the session shows.
#
# The image is a computer's, not a phone's: systemd-hostnamed reads /etc/machine-info, and the shell asks it for the
# machine's chassis (shell-atoll/chassis.js). CHASSIS=desktop there is what makes the extension leave the phone's
# parts out (the torch, the bootloader, the session switch, the keyboard's overlap and words, the first PIN) and
# start the session unlocked.
#
# Needs root (sudo -n), mmdebstrap, e2fsprogs, gnupg and the network.
set -eu
OUT=${1:?usage: desktop.sh OUT}
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../.." && pwd)
for c in mmdebstrap mke2fs e2fsck debugfs gpg tar; do command -v $c > /dev/null || { echo "needs $c" >&2; exit 1; }; done
# OUT may be there already (the CI makes it before the build), but it must not hold a build of its own
[ ! -e "$OUT/rootfs.img" ] || { echo "$OUT holds an image already" >&2; exit 1; }
mkdir -p "$OUT/logs"
OUT=$(cd "$OUT" && pwd)
LOG=$OUT/logs

# 1. the keyrings. apt verifies a repository's signature with a keyring on the machine that runs apt, and the path in
#    the apt source is that machine's path: so the build's own keyring is a merged one (Atoll's key and Debian's) in a
#    temporary directory, and the image gets Atoll's own key where atoll-archive-keyring puts it (the package's own
#    apt source names that path, so the file the image ends up with is the package's own, not a second one).
KT=$(mktemp -d /tmp/atoll-desktop-keys.XXXXXX)
chmod 755 "$KT"
export GNUPGHOME=$(mktemp -d /tmp/atoll-desktop-gnupg.XXXXXX)
chmod 700 "$GNUPGHOME"
gpg --batch --quiet --import "$repo/atoll/archive/atoll-archive-keyring.gpg" 2>/dev/null || true
gpg --batch --quiet --import "${DEBIAN_KEYRING:-/usr/share/keyrings/debian-archive-keyring.gpg}" 2>/dev/null || true
gpg --batch --quiet --export > "$KT/all.gpg"
chmod 644 "$KT/all.gpg"
# the image's own copy of Atoll's key, where the package puts it
cp "$repo/atoll/archive/atoll-archive-keyring.gpg" "$KT/atoll-archive-keyring.gpg"
chmod 644 "$KT/atoll-archive-keyring.gpg"
# 2. VibeOS's shell extension as a package of its own, for amd64: the tree's extension/ is the same JS VibeOS ships
#    (the extension is architecture-free), but VibeOS's archive has no amd64 build of it, and Atoll's extension
#    depends on it. The package carries the tree's extension/ and the version VibeOS's own has (1:0.1.8), so the
#    dependency holds.
VIBEOS_DEB=$OUT/gnome-shell-extension-vibeos_1.0.1.8_all.deb
build_vibeos_deb() {
	d=$(mktemp -d)
	mkdir -p "$d/DEBIAN" "$d/usr/share/gnome-shell/extensions/shell@vibeos"
	cp -r "$repo/extension/." "$d/usr/share/gnome-shell/extensions/shell@vibeos/"
	rm -rf "$d/usr/share/gnome-shell/extensions/shell@vibeos/tools" \
		"$d/usr/share/gnome-shell/extensions/shell@vibeos/tests" \
		"$d/usr/share/gnome-shell/extensions/shell@vibeos/po" \
		"$d/usr/share/gnome-shell/extensions/shell@vibeos/__pycache__"
	rm -f "$d/usr/share/gnome-shell/extensions/shell@vibeos/meson.build" \
		"$d/usr/share/gnome-shell/extensions/shell@vibeos/home.js" \
		"$d/usr/share/gnome-shell/extensions/shell@vibeos/appmem.py" \
		"$d/usr/share/gnome-shell/extensions/shell@vibeos/sounds/README"
	cat > "$d/DEBIAN/control" <<EOF
Package: gnome-shell-extension-vibeos
Version: 1:0.1.8
Architecture: all
Multi-Arch: foreign
Section: admin
Priority: optional
Maintainer: Pascal Garber <pascal@artandcode.studio>
Homepage: https://github.com/pulpoff/vibeos
Description: VibeOS's shell extension, built for this image
 The tree's copy of VibeOS's shell extension (extension/), packaged for amd64:
 VibeOS's archive has no amd64 build of it.
EOF
	chmod 755 "$d/usr/share/gnome-shell/extensions/shell@vibeos/appmem.py" 2>/dev/null || true
	dpkg-deb --build -Znone "$d" "$VIBEOS_DEB" > /dev/null
	rm -rf "$d"
}
build_vibeos_deb

# 2b. Atoll's own shell extension, built from this tree: the archive's build (0.1.19) is older than the tree and
#     has no chassis.js, so the extension cannot tell a phone from a computer. The version is the archive's, so
#     atoll-session's pin (gnome-shell-extension-atoll (= 0.1.19)) still holds; the files are the tree's.
ATOLL_DEB=$OUT/gnome-shell-extension-atoll_0.1.19_all.deb
build_atoll_deb() {
	d=$(mktemp -d)
	mkdir -p "$d/DEBIAN" "$d/usr/share/gnome-shell/extensions/shell@atoll" "$d/usr/share/glib-2.0/schemas" \
		"$d/usr/share/locale/de/LC_MESSAGES"
	cp -r "$repo/atoll/shell-atoll/." "$d/usr/share/gnome-shell/extensions/shell@atoll/"
	cp "$repo/atoll/schemas/org.gnome.shell.extensions.atoll.gschema.xml" "$d/usr/share/glib-2.0/schemas/"
	# the words the extension shows: one catalogue, as the tree's package ships it
	if command -v msgfmt > /dev/null 2>&1; then
		for po in "$repo"/atoll/po/*.po; do
			[ -f "$po" ] || continue
			l=$(basename "$po" .po)
			mkdir -p "$d/usr/share/locale/$l/LC_MESSAGES"
			msgfmt -o "$d/usr/share/locale/$l/LC_MESSAGES/atoll.mo" "$po" || true
		done
	fi
	cat > "$d/DEBIAN/control" <<EOF
Package: gnome-shell-extension-atoll
Version: 0.1.19
Architecture: all
Multi-Arch: foreign
Section: admin
Priority: optional
Maintainer: Pascal Garber <pascal@artandcode.studio>
Homepage: https://github.com/atoll-os/atoll
Depends: gnome-shell (>= 51~), gnome-shell (<< 52~), gnome-shell-extension-vibeos (>= 1:0.1.8), dconf-gsettings-backend | gsettings-backend
Description: Atoll's shell extension, built from this tree
 The phone's functions for GNOME Shell Mobile, taken from VibeOS's extension without its look.
 Built from this tree for the amd64 image: the archive's build is older and has no chassis.js.
EOF
	dpkg-deb --build -Znone "$d" "$ATOLL_DEB" > /dev/null
	rm -rf "$d"
}
build_atoll_deb

# 3. the root file system, as a tar: Debian sid for amd64 with Atoll's archive as a source
mmdebstrap --arch=amd64 --variant=important --mode=root --format=tar --keyring="$KT" \
	--hook-dir=/usr/share/mmdebstrap/hooks/file-mirror-automount \
	--aptopt='DPkg::Options::=--force-confdef' \
	--aptopt='DPkg::Options::=--force-confold' \
	--aptopt='APT::Install-Recommends "true"' \
	--aptopt='DEBIAN_FRONTEND=noninteractive' \
	--setup-hook='mkdir -p "$1/etc/apt/sources.list.d" "$1/usr/share/keyrings"' \
	--setup-hook='cp "'"$KT"'/all.gpg" "$1/usr/share/keyrings/"' \
	--setup-hook='printf "Types: deb\nURIs: https://atoll-os.github.io/atoll-archive/deb\nSuites: atoll\nComponents: main\nSigned-By: '"$KT"'/all.gpg\n" > "$1/etc/apt/sources.list.d/00-atoll-build.sources"' \
	--include=systemd,systemd-sysv,gdm3,gnome-core,gnome-session,gnome-shell,atoll-session,atoll-apps,atoll-branding,atoll-os-release,gnome-shell-extension-atoll,atoll-flatpak-defaults,atoll-archive-keyring,atoll-mobile-shell,linux-image-amd64,dbus,dbus-x11,ca-certificates,locales \
	--include="$VIBEOS_DEB" \
	sid "$OUT/rootfs.tar" https://deb.debian.org/debian > "$LOG/desktop-mmdebstrap.log" 2>&1 || {
		tail -n 40 "$LOG/desktop-mmdebstrap.log" >&2
		exit 1
	}
echo "desktop: root $(du -h "$OUT/rootfs.tar" | cut -f1)"

# 4. the root file system, unpacked into a directory. The device nodes are left out: they are made in the image
#    itself (step 12), because a build machine without the privilege to make them cannot unpack them either.
M=$(mktemp -d)
cleanup() { rm -rf "$M" "$KT" "${GNUPGHOME:-}"; }
trap cleanup EXIT
# security.selinux is the host's label, not part of the image: only the other xattrs are wanted
tar -C "$M" --numeric-owner --xattrs --xattrs-include='*' --xattrs-exclude='security.selinux' \
	--exclude='./dev/console' --exclude='./dev/full' --exclude='./dev/null' --exclude='./dev/ptmx' \
	--exclude='./dev/random' --exclude='./dev/tty' --exclude='./dev/urandom' --exclude='./dev/zero' \
	-xpf "$OUT/rootfs.tar"
rm -f "$OUT/rootfs.tar"

# 4b. Atoll's shell extension, from this tree: the archive's build is older and has no chassis.js, so the extension
#     in the image could not tell a phone from a computer. The package is installed over the archive's (the same
#     version, so atoll-session's pin still holds), and the tree's files are the ones that are in the image.
cp "$ATOLL_DEB" "$M/tmp/gnome-shell-extension-atoll.deb"
chroot "$M" dpkg -i /tmp/gnome-shell-extension-atoll.deb > "$LOG/desktop-dpkg.log" 2>&1 || {
	tail -n 20 "$LOG/desktop-dpkg.log" >&2
	exit 1
}
rm -f "$M/tmp/gnome-shell-extension-atoll.deb"
[ -f "$M/usr/share/gnome-shell/extensions/shell@atoll/chassis.js" ] || {
	echo "the extension's chassis.js is missing from the image" >&2
	exit 1
}

# 5. the schemas the shell reads: libvibeos's (VibeOS's shell modules read them, the tree's copy, as the tests do)
#    and Atoll's own. Atoll's comes from the tree, not from the archive: the archive's build is older and its
#    schema has no 'chassis' key, and the extension asks for that key to tell a phone from a computer.
mkdir -p "$M/usr/share/glib-2.0/schemas"
cp "$repo"/libvibeos/data/*.gschema.xml "$M/usr/share/glib-2.0/schemas/" 2>/dev/null || true
cp "$repo"/atoll/schemas/*.gschema.xml "$M/usr/share/glib-2.0/schemas/"
grep -q 'key name="chassis"' "$M/usr/share/glib-2.0/schemas/org.gnome.shell.extensions.atoll.gschema.xml" \
	|| { echo "the shell's chassis key is missing from the image" >&2; exit 1; }

# 6. the machine's chassis: a computer, not a handset. systemd-hostnamed reads /etc/machine-info
printf 'CHASSIS=desktop\n' > "$M/etc/machine-info"

# 7. the user, the host name, the label, the graphical target
G=$(for g in sudo audio video render input plugdev netdev bluetooth dialout; do
	getent group $g > /dev/null && printf '%s,' $g; done | sed 's/,$//')
chroot "$M" useradd -m -u 1000 -s /bin/bash -c User -G "$G" user
printf 'user:147147\n' | chroot "$M" chpasswd
echo atoll-desktop > "$M/etc/hostname"
printf '127.0.0.1\tlocalhost\n127.0.1.1\tatoll-desktop\n::1\tlocalhost ip6-localhost ip6-loopback\n' > "$M/etc/hosts"
printf '# the root file system, by its ext4 label\nLABEL=atoll-desktop  /  ext4  defaults,noatime  0 1\n' > "$M/etc/fstab"
mkdir -p "$M/etc/systemd/system"
ln -sf /lib/systemd/system/graphical.target "$M/etc/systemd/system/default.target"
chroot "$M" systemctl disable ssh.service ssh.socket > /dev/null 2>&1 || true
rm -f "$M"/etc/ssh/ssh_host_*
: > "$M/etc/machine-id"; rm -f "$M/var/lib/dbus/machine-id"

# 8. GDM logs the user in without a password, as on the phone. GDM reads its settings out of /etc/gdm3/daemon.conf
#    (custom.conf is only /run/gdm3/custom.conf, which is a runtime file), so the keys go there
python3 -I - "$M/etc/gdm3/daemon.conf" <<'EOF'
import re, sys
p = sys.argv[1]
try:
    s = open(p).read()
except FileNotFoundError:
    s = '[daemon]\n'
# the two keys go into the [daemon] section; an image that has them elsewhere is rewritten
s = re.sub(r'(?m)^[#\s]*AutomaticLogin(Enable)?\s*=.*$', '', s)
if not re.search(r'(?m)^\s*\[daemon\]', s):
    s = '[daemon]\n' + s
s = s.replace('[daemon]', '[daemon]\nAutomaticLoginEnable = true\nAutomaticLogin = user', 1)
open(p, 'w').write(s)
EOF
grep -q '^AutomaticLogin = user$' "$M/etc/gdm3/daemon.conf" || { echo "GDM's automatic login not set" >&2; exit 1; }
grep -q '^AutomaticLoginEnable = true$' "$M/etc/gdm3/daemon.conf" || { echo "GDM's automatic login not enabled" >&2; exit 1; }

# 8a. the session the user gets: the atoll session, as on the phone (image/system.sh writes the same line).
#     GDM reads the user's Session= out of AccountsService; without it the session chooser would start
#     GNOME's own session, which is not the atoll one (and would not run the atoll shell at all)
mkdir -p "$M/var/lib/AccountsService/users"
cat > "$M/var/lib/AccountsService/users/user" <<'EOF'
[User]
SystemAccount=false
Session=atoll
EOF
chmod 644 "$M/var/lib/AccountsService/users/user"

# 9. the journal is kept, so the boot's journal can be read off the image afterwards
mkdir -p "$M/var/log/journal" "$M/etc/systemd/journald.conf.d"
printf '[Journal]\nStorage=persistent\nSyncIntervalSec=15s\n' > "$M/etc/systemd/journald.conf.d/90-desktop.conf"

# 10. the schemas the shell reads are compiled
chroot "$M" glib-compile-schemas /usr/share/glib-2.0/schemas > /dev/null 2>&1 || true

# 11. the image: an ext4 file, filled from the directory. mke2fs -d needs no loop mount
SIZE=${DESKTOP_IMAGE_SIZE:-6G}
truncate -s "$SIZE" "$OUT/rootfs.img"
mke2fs -q -t ext4 -L atoll-desktop -b 4096 -I 256 -O ^orphan_file,^metadata_csum_seed -d "$M" "$OUT/rootfs.img" > "$LOG/desktop-mke2fs.log" 2>&1 || {
	tail -n 20 "$LOG/desktop-mke2fs.log" >&2
	exit 1
}

# 12. the device nodes, made in the image: devtmpfs mounts over /dev at boot, but the kernel's console has to
#     exist before that, and a build machine may not have the privilege to make a node on its own file system
while read -r name type major minor; do
	[ -n "$name" ] || continue
	debugfs -w -R "mknod /dev/$name $type $major $minor" "$OUT/rootfs.img" >> "$LOG/desktop-mke2fs.log" 2>&1 || true
done <<'NODES'
console c 5 1
null c 1 3
zero c 1 5
full c 1 7
random c 1 8
urandom c 1 9
tty c 5 0
ptmx c 5 2
NODES

e2fsck -fn "$OUT/rootfs.img" > "$LOG/desktop-e2fsck.log" 2>&1 || true
rm -rf "$M" "$KT" "${GNUPGHOME:-}"
trap - EXIT
echo "desktop: image $OUT/rootfs.img ($(stat -c %s "$OUT/rootfs.img") bytes)"
