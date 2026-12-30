#!/bin/sh
# system.sh OUT: Atoll's system image: VibeOS's image/build-system.sh with Atoll's inputs, then the default session.
#
#   sudo atoll/image/system.sh OUT
#
# OUT holds base.img (build-base.sh's) and inputs/ (fetch.sh's); the image is OUT/system/rootfs.img (the base is moved,
# not copied: it is a copy already), the build's logs OUT/logs/system-*. Atoll's differences from VibeOS's own build:
#   - KIT is make-kit.sh's (the GNOME apps of session/apps' switched roles stay: atoll-apps)
#   - EXTRA_DEBS carries Atoll's packages (fetch.sh), so atoll-session, the extension, the Flatpak defaults and the
#     archive's key and source are in the image
#   - Atoll's forks of GNOME's apps come from Atoll's archive in the last step, with atoll-apps, whose Depends names
#     them, and with what they need from there (Priel); archive-builds.atoll lists them
#   - atoll-mobile-shell (fetch.sh's atoll-shell/) is installed over vibeos-mobile-shell after build-system.sh: that
#     script takes no other name, so it gets VibeOS's package, and the swap is Atoll's own step (the new package
#     Conflicts/Replaces/Provides the old; both are Protected, so apt's solver removes the old one only when named,
#     vibeos-mobile-shell-, and with --allow-remove-essential)
#   - GNOME Settings (Atoll's fork) and atoll-apps, which depends on it, come after build-system.sh, from inputs/late:
#     that script removes gnome-control-center, aborts if it is installed, and has vibeos-settings Conflict with it.
#     vibeos-settings goes first, repacked as +atoll1 without the Conflicts and the files the fork owns
#     (settings/repack-vibeos-settings.sh), then the fork and atoll-apps in one apt run
#   - the packages of system-packages.atoll at Debian's version, at least the one named there (WebKitGTK and mutter,
#     in place of VibeOS's +neoN and +gpN)
#   - gnome-sushi and LibreOffice leave the base first (debian-out.atoll)
#   - VibeOS's apps that session/apps replaces are removed (replaced.atoll), as the last step with packages
#   - Plymouth's theme is atoll (atoll-branding's, /etc/plymouth/plymouthd.conf), os-release says ID=atoll
#     (atoll-os-release's diversion, from the package itself)
#   - the user's session is ATOLL_DEFAULT_SESSION (atoll when unset); VibeOS's session stays installed and offered
# The other settings are build-system.sh's (SYSTEM_VERSION 0.1.8, ALLOW_UPGRADES, ...).
set -eu
here=$(cd "$(dirname "$0")" && pwd)
. "$here/own-build.sh"
repo=$(cd "$here/../.." && pwd)
O=${1:?usage: system.sh OUT}
[ "$(id -u)" = 0 ] || { echo "run as root (sudo)" >&2; exit 1; }
O=$(cd "$O" && pwd)
SESSION=${ATOLL_DEFAULT_SESSION:-atoll}
IN=$O/inputs
[ -f "$O/base.img" ] || { echo "$O/base.img: no base image" >&2; exit 1; }
set -- "$IN"/mobile/vibeos-mobile-shell_*_arm64.deb
[ $# = 1 ] && [ -f "$1" ] || { echo "$IN/mobile: not exactly one vibeos-mobile-shell" >&2; exit 1; }
set -- "$1" "$IN"/atoll-shell/atoll-mobile-shell_*_arm64.deb
[ $# = 2 ] && [ -f "$2" ] || { echo "$IN/atoll-shell: not exactly one atoll-mobile-shell" >&2; exit 1; }
AMS=$2

mkdir -p "$O/system"
mv "$O/base.img" "$O/system/rootfs.img"
rm -rf "$O/kit"
sh "$here/make-kit.sh" "$O/kit"

# atoll-flatpak-defaults conflicts with gnome-software-plugin-deb (PackageKit's apt plugin: the System update does
# apt's work), which the base has; build-system.sh allows no other removal in its plan, so it goes first
M=$(mktemp -d)
trap 'umount "$M" 2>/dev/null || true; rmdir "$M"' EXIT
# build-base.sh shrinks the file system to its content; build-system.sh grows it to 12 GiB only afterwards, so grow it
# here the same way (it does it again, harmlessly)
e2fsck -fy "$O/system/rootfs.img" > /dev/null 2>&1 || [ $? -le 1 ]
truncate -s 12G "$O/system/rootfs.img"
resize2fs "$O/system/rootfs.img" > /dev/null 2>&1
mount -o loop "$O/system/rootfs.img" "$M"
chroot "$M" /usr/bin/env -i PATH=/usr/sbin:/usr/bin:/sbin:/bin DEBIAN_FRONTEND=noninteractive \
	apt-get -y -q remove gnome-software-plugin-deb
# GNOME's preview and the LibreOffice it needs (debian-out.atoll), before build-system.sh marks them manual
sh "$here/debian-out.sh" "$M"
# build-base.sh's Debian has a newer WebKitGTK than VibeOS's +neoN, and build-system.sh installs without
# --allow-downgrades; the r7 base it was written for held +neo1, and it lifts a hold on these two itself
# (the base has no apt lists: update first, with the host's resolv.conf, and no service starts)
mkdir -p "$M/tmp/wk"; cp "$IN"/webkit/*.deb "$M/tmp/wk/"
[ ! -e "$M/etc/resolv.conf" ] && [ ! -L "$M/etc/resolv.conf" ] || mv "$M/etc/resolv.conf" "$M/etc/resolv.conf.atoll"
cp -L /etc/resolv.conf "$M/etc/resolv.conf"
printf '#!/bin/sh\nexit 101\n' > "$M/usr/sbin/policy-rc.d"; chmod 755 "$M/usr/sbin/policy-rc.d"
chroot "$M" /usr/bin/env -i PATH=/usr/sbin:/usr/bin:/sbin:/bin DEBIAN_FRONTEND=noninteractive \
	sh -c 'apt-get -q update && apt-get -y -q --allow-downgrades install /tmp/wk/*.deb && apt-mark hold libwebkitgtk-6.0-4 libjavascriptcoregtk-6.0-1'
rm -rf "$M/tmp/wk" "$M/usr/sbin/policy-rc.d" "$M"/var/lib/apt/lists/*_*
rm -f "$M/etc/resolv.conf"; [ ! -e "$M/etc/resolv.conf.atoll" ] && [ ! -L "$M/etc/resolv.conf.atoll" ] || mv "$M/etc/resolv.conf.atoll" "$M/etc/resolv.conf"
umount "$M"

VIBEOS_OUT=$O SYSTEM_VERSION=${SYSTEM_VERSION:-0.1.8} VDEBS=$IN/vdebs MUTTER=$IN/mutter SPEECH=$IN/speech WEBKIT=$IN/webkit \
	MOBILE_DEB=$1 EXTRA_DEBS=$IN/extra KIT=$O/kit \
	"$repo/image/build-system.sh" "$O/system/rootfs.img"

# build-system.sh shrank the file system again: room for the swap
e2fsck -fy "$O/system/rootfs.img" > /dev/null 2>&1 || [ $? -le 1 ]
truncate -s 12G "$O/system/rootfs.img"
resize2fs "$O/system/rootfs.img" > /dev/null 2>&1
mount -o loop "$O/system/rootfs.img" "$M"

# atoll-mobile-shell in place of vibeos-mobile-shell (the image's apt has no lists: update first, with the host's resolv.conf),
# and in the same step the packages of system-packages.atoll at Debian's version and those of archive-builds.atoll
# from Atoll's archive, at the version it has (atoll-archive-keyring, installed by build-system.sh, brings its source and
# pin 1002); below, each has to be the build named there or a newer one. Some of those sort before the build they replace (ModemManager's +atoll1 before VibeOS's +surya3, Calls'
# before Debian's +b1): --allow-downgrades
# (/unstable: Debian's, also where VibeOS's build of the same version sorts after it, as mutter's +gp1; build-system.sh
# holds that one)
ADD=$(awk '$1 == "pkg" { printf "%s/unstable ", $2 }' "$here/system-packages.atoll")
OWN=$(awk '$1 == "pkg" { printf "%s ", $2 }' "$here/archive-builds.atoll")
mkdir -p "$M/tmp/ams" "$M/tmp/late"; cp "$AMS" "$M/tmp/ams/"; cp "$IN"/late/*.deb "$M/tmp/late/"
[ ! -e "$M/etc/resolv.conf" ] && [ ! -L "$M/etc/resolv.conf" ] || mv "$M/etc/resolv.conf" "$M/etc/resolv.conf.atoll"
cp -L /etc/resolv.conf "$M/etc/resolv.conf"
printf '#!/bin/sh\nexit 101\n' > "$M/usr/sbin/policy-rc.d"; chmod 755 "$M/usr/sbin/policy-rc.d"
chroot "$M" /usr/bin/env -i PATH=/usr/sbin:/usr/bin:/sbin:/bin DEBIAN_FRONTEND=noninteractive \
	ADD="$ADD" OWN="$OWN" sh -c 'apt-get -q update && { [ -z "$ADD" ] || apt-mark unhold $(printf "%s\n" $ADD | sed "s|/.*||"); } &&
		apt-get -y -q --no-install-recommends -o Dpkg::Options::=--force-confdef install /tmp/late/vibeos-settings_*.deb &&
		apt-get -y -q --no-install-recommends --allow-remove-essential --allow-downgrades -o Dpkg::Options::=--force-confdef install /tmp/ams/*.deb /tmp/late/gnome-control-center*.deb /tmp/late/atoll-apps_*.deb vibeos-mobile-shell- $ADD $OWN'
rm -rf "$M/tmp/ams" "$M/tmp/late" "$M/usr/sbin/policy-rc.d" "$M"/var/lib/apt/lists/*_*
chroot "$M" apt-get -q clean
rm -f "$M/etc/resolv.conf"; [ ! -e "$M/etc/resolv.conf.atoll" ] && [ ! -L "$M/etc/resolv.conf.atoll" ] || mv "$M/etc/resolv.conf.atoll" "$M/etc/resolv.conf"
[ "$(chroot "$M" dpkg-query -W -f '${db:Status-Abbrev}' vibeos-mobile-shell 2>/dev/null || true)" != "ii " ] ||
	{ echo "vibeos-mobile-shell is still installed" >&2; exit 1; }
echo "system: atoll-mobile-shell $(chroot "$M" dpkg-query -W -f '${Version}' atoll-mobile-shell) in place of vibeos-mobile-shell"
for p in gnome-control-center gnome-control-center-data vibeos-settings atoll-apps; do
	[ "$(chroot "$M" dpkg-query -W -f '${db:Status-Abbrev}' "$p" 2>/dev/null || true)" = "ii " ] || { echo "$p is not installed" >&2; exit 1; }
done
echo "system: GNOME Settings $(chroot "$M" dpkg-query -W -f '${Version}' gnome-control-center) next to vibeos-settings $(chroot "$M" dpkg-query -W -f '${Version}' vibeos-settings)"
awk '$1 == "pkg" { print $2, $3 }' "$here/system-packages.atoll" | while read -r p min; do
	v=$(chroot "$M" dpkg-query -W -f '${Version}' "$p")
	dpkg --compare-versions "$v" ge "$min" || { echo "$p $v: system-packages.atoll wants $min or newer" >&2; exit 1; }
	echo "system: $p $v"
done
awk '$1 == "pkg" { print $2, $3 }' "$here/archive-builds.atoll" | while read -r p want; do
	v=$(chroot "$M" dpkg-query -W -f '${Version}' "$p")
	st=$(chroot "$M" dpkg-query -W -f '${db:Status-Abbrev}' "$p")
	own_build "$v" "$want" && [ "$st" = "ii " ] || { echo "$p $v ($st): archive-builds.atoll wants Atoll's $want or newer, not held" >&2; exit 1; }
	echo "system: $p $v (Atoll's archive)"
done

# the apps of VibeOS's that others have replaced (replaced.atoll)
sh "$here/remove-replaced.sh" "$M"

# Plymouth: the theme atoll-branding ships (the device package's plymouthd.conf, when one is installed later, chooses its own)
[ -f "$M/usr/share/plymouth/themes/atoll/atoll.plymouth" ] || { echo "no Plymouth theme atoll in the image" >&2; exit 1; }
install -d "$M/etc/plymouth"
printf '[Daemon]\nTheme=atoll\n' > "$M/etc/plymouth/plymouthd.conf"
grep -qx 'ID=atoll' "$M/usr/lib/os-release" || { echo "/usr/lib/os-release is not Atoll's" >&2; exit 1; }

# the default session: build-system.sh writes vibeos
[ -f "$M/usr/share/wayland-sessions/$SESSION.desktop" ] || [ -f "$M/usr/share/xsessions/$SESSION.desktop" ] ||
	{ echo "no session $SESSION in the image" >&2; exit 1; }
F=$M/var/lib/AccountsService/users/user
sed -i "s/^Session=.*/Session=$SESSION/" "$F"
grep -qx "Session=$SESSION" "$F" || { echo "the user's Session= is not $SESSION" >&2; exit 1; }
echo "system: the user's session is $SESSION"

# No PIN of the owner's yet: the image carries the account password VibeOS's README publishes, so everyone who read it
# can unlock a fresh phone. The mark in the form file (root's, 0644, the file the lock screen reads for the PIN's
# length) says so, and the session asks for a PIN before its lock screen takes any secret: shell-atoll/firstpin.js puts
# a dialog over it, and atoll-set-own-password accepts an empty current secret only while this file says "first",
# replacing it with the new form in the same step. A phone that was upgraded has no such file and keeps its own PIN.
install -d -m 755 -o 0 -g 0 "$M/var/lib/atoll/screen-lock"
printf 'first\n' > "$M/var/lib/atoll/screen-lock/user"
chmod 644 "$M/var/lib/atoll/screen-lock/user"; chown 0:0 "$M/var/lib/atoll/screen-lock/user"
echo "system: the user has no PIN of their own yet (/var/lib/atoll/screen-lock/user: first)"
umount "$M"
e2fsck -fy "$O/system/rootfs.img" > /dev/null 2>&1 || [ $? -le 1 ]
resize2fs -M "$O/system/rootfs.img" > /dev/null 2>&1; resize2fs -M "$O/system/rootfs.img" > /dev/null 2>&1
BC=$(dumpe2fs -h "$O/system/rootfs.img" 2>/dev/null | sed -n 's/^Block count: *//p')
truncate -s $((BC * 4096)) "$O/system/rootfs.img"
echo "system: $O/system/rootfs.img, $(stat -c %s "$O/system/rootfs.img") bytes"
