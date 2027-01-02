#!/bin/sh
# test.sh DEBDIR: the Hylki package of DEBDIR (build.sh's OUTDIR), in a fresh debian:sid container, which it changes (it
# installs packages). Runs as root. Checks, in this order:
#   1. upstream's own package of the same version (pinned by its sha256) does not show "Senden" on a phone: phone.sh sees
#      the fault the patches are for
#   2. ours goes over it, brings no apt source, and is what a mailto: link and an .eml file can open
#   3. ours fits (phone.sh)
set -eu

[ "$(id -u)" = 0 ] || { echo "test.sh: run as root, in a fresh debian:sid container" >&2; exit 1; }
here=$(cd "$(dirname "$0")" && pwd)
debs=$(cd "${1:?usage: test.sh DEBDIR}" && pwd)
arch=$(dpkg --print-architecture)
case $arch in
amd64) sha=54b7cfcb40eb56ad231d7fa2c576bcbdb469463774aca1e1686eabbf7be2bae5 ;;
arm64) sha=751f109dd01637d50530033129dcae65c32f5d4cc0271b2b2f72423e9e3a1fbf ;;
*) echo "test.sh: no upstream package for $arch" >&2; exit 1 ;;
esac
up=$(sed -n 's/^UPSTREAM=//p' "$here/build.sh")
set -- "$debs"/hylki_*_"$arch.deb"
[ $# = 1 ] && [ -f "$1" ] || { echo "test.sh: not one hylki deb in $debs" >&2; exit 1; }
ours=$1
fail() { echo "FAIL: $*" >&2; exit 1; }

export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq --no-install-recommends ca-certificates curl sway dbus-daemon at-spi2-core python3-gi \
	gir1.2-atspi-2.0 locales adwaita-icon-theme fonts-adwaita-sans gnome-keyring desktop-file-utils > /dev/null
t=$(mktemp -d)
trap 'rm -rf "$t"' EXIT
curl -fsSL -o "$t/upstream.deb" "https://github.com/hyprlab/hylki/releases/download/v$up/hylki_$up-1_$arch.deb"
echo "$sha  $t/upstream.deb" | sha256sum -c -
# its apt source is not to be asked: it goes before the next apt call
apt-get install -y -qq --no-install-recommends "$t/upstream.deb" > /dev/null
rm -f /etc/apt/sources.list.d/hylki.sources /etc/apt/sources.list.d/hylki-beta.sources
echo "upstream's hylki $up:"
EXPECT=broken sh "$here/phone.sh"
apt-get purge -y -qq hylki > /dev/null

apt-get install -y -qq --no-install-recommends "$ours" > /dev/null
echo "ours, $(dpkg-query -W hylki):"
! dpkg -L hylki | grep '^/etc/apt' || fail "the package has an apt source"
! ls /etc/apt/sources.list.d | grep hylki || fail "there is an apt source of Hylki's"
d=/usr/share/applications/co.hyprlab.Hylki.desktop
desktop-file-validate "$d" || fail "$d"
for m in x-scheme-handler/mailto message/rfc822; do
	grep -q "^MimeType=.*$m;" "$d" || fail "$d does not open $m"
done
ls /usr/share/locale/de/LC_MESSAGES/hylki.mo > /dev/null
echo "  ok: no apt source, opens mailto: links and message files"
sh "$here/phone.sh"
echo "test.sh: ok"
