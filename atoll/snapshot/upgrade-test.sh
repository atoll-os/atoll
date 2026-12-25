#!/bin/sh
# upgrade-test.sh DEB [PREF]: how apt upgrades to this gnome-snapshot on a phone with an older atoll-phone, whose udev
# rule leaves the video encoder of some phones open, and on a computer without atoll-phone. apt and dpkg really install,
# in made-up roots and with empty packages that have DEB's version and Breaks. Runs as root in a debian:sid container
# with apt-utils. PREF is Atoll's apt pin (../archive/atoll-builds.pref).
set -eu

DEB=$1 PREF=${2:-$(cd "$(dirname "$0")" && pwd)/../archive/atoll-builds.pref}
[ -r "$PREF" ] || { echo "no $PREF" >&2; exit 1; }
NEW=$(dpkg-deb -f "$DEB" Version) BREAKS=$(dpkg-deb -f "$DEB" Breaks)
OLD='51.0-2+atoll2' FAILS=0
t=$(mktemp -d); trap 'rm -rf "$t"' EXIT
echo "gnome-snapshot $NEW, Breaks: ${BREAKS:-nothing}"

# deb DIR PACKAGE VERSION [FIELD...]: an empty package
deb() {
	b=$t/build; rm -rf "$b"; mkdir -p "$b/DEBIAN" "$1"; f="$1/$2_$3.deb"
	printf 'Package: %s\nVersion: %s\nArchitecture: all\nMaintainer: t <t@example.org>\nDescription: t\n' "$2" "$3" > "$b/DEBIAN/control"
	shift 3
	for l; do printf '%s\n' "$l" >> "$b/DEBIAN/control"; done
	dpkg-deb --root-owner-group -b "$b" "$f" > /dev/null
}
S="Recommends: atoll-phone" A="Depends: gnome-snapshot (>= 51.0-2+atoll1)"
deb "$t/old" gnome-snapshot "$OLD"; deb "$t/old" atoll-phone 0.1.39; deb "$t/old" atoll-session 0.1.39 "$S"; deb "$t/old" atoll-apps 0.1.39 "$A"
deb "$t/snapshot" gnome-snapshot "$NEW" ${BREAKS:+"Breaks: $BREAKS"}
deb "$t/phone" atoll-phone 0.1.40; deb "$t/phone" atoll-session 0.1.40 "$S"; deb "$t/phone" atoll-apps 0.1.40 "$A"

# archive NAME DIR...: Atoll's archive with the packages of these directories
archive() {
	a=$t/archive-$1; shift; mkdir -p "$a"
	for d; do cp "$d"/*.deb "$a/"; done
	(cd "$a" && apt-ftparchive packages . > Packages && apt-ftparchive -o APT::FTPArchive::Release::Origin=Atoll release . > Release)
}
archive both "$t/old" "$t/snapshot" "$t/phone"
archive early "$t/old" "$t/snapshot"

# try WHAT ARCHIVE COMMAND EXPECTED PACKAGE...: with these old packages installed, what is installed after COMMAND.
# As in an image, only gnome-snapshot and atoll-session are asked for, atoll-phone came with atoll-session
try() {
	what=$1 a=$t/archive-$2 cmd=$3 want=$4; shift 4
	r=$t/root; rm -rf "$r"; mkdir -p "$r/var/lib/dpkg/updates" "$r/var/lib/dpkg/info" "$r/lists/partial" "$r/cache/archives/partial" "$r/prefs" "$r/empty"
	: > "$r/var/lib/dpkg/status"; cp "$PREF" "$r/prefs/atoll-builds.pref"
	echo "deb [trusted=yes] file:$a ./" > "$r/sources.list"
	printf 'Package: atoll-phone\nArchitecture: all\nAuto-Installed: %s\n\n' "${AUTO:-1}" > "$r/extended_states"
	cat > "$r/apt.conf" <<-A
	Dir "$r/"; Dir::State "$r/"; Dir::State::lists "$r/lists/"; Dir::State::status "$r/var/lib/dpkg/status";
	Dir::State::extended_states "$r/extended_states"; Dir::Cache "$r/cache/"; Dir::Etc "$r/"; Dir::Log "$r/";
	Dir::Etc::sourcelist "$r/sources.list"; Dir::Etc::sourceparts "$r/empty"; Dir::Etc::preferences "$r/none";
	Dir::Etc::preferencesparts "$r/prefs"; Dir::Etc::parts "$r/empty"; Dir::Bin::dpkg "/usr/bin/dpkg";
	DPkg::Options { "--root=$r"; }; APT::Sandbox::User "root"; Acquire::Languages "none";
	A
	for p; do dpkg --root="$r" -i "$t/old/$p"_*.deb > /dev/null; done
	export APT_CONFIG="$r/apt.conf"
	{ apt-get -q update && apt-get -y -q $cmd; } > "$r/log" 2>&1 || { echo "  apt-get $cmd: exit $?"; cat "$r/log"; }
	unset APT_CONFIG
	got=$(dpkg-query --admindir="$r/var/lib/dpkg" -W -f '${db:Status-Abbrev}${Package} ${Version};' | sed 's/ii *//g')
	if [ "$got" = "$want" ]; then echo "  ok: $what ($cmd)"
	else echo "  FAIL: $what ($cmd): '$got', not '$want'"; sed 's/^/    /' "$r/log"; FAILS=$((FAILS + 1)); fi
}
for c in upgrade full-upgrade "full-upgrade --autoremove"; do
	try "both come together" both "$c" "atoll-apps 0.1.40;atoll-phone 0.1.40;atoll-session 0.1.40;gnome-snapshot $NEW;" atoll-phone atoll-session gnome-snapshot atoll-apps
	try "no atoll-phone 0.1.40 yet: nothing changes" early "$c" "atoll-apps 0.1.39;atoll-phone 0.1.39;atoll-session 0.1.39;gnome-snapshot $OLD;" atoll-phone atoll-session gnome-snapshot atoll-apps
	try "the same without atoll-apps" early "$c" "atoll-phone 0.1.39;atoll-session 0.1.39;gnome-snapshot $OLD;" atoll-phone atoll-session gnome-snapshot
	AUTO=0 try "the same with only atoll-phone, installed by hand" early "$c" "atoll-phone 0.1.39;gnome-snapshot $OLD;" atoll-phone gnome-snapshot
	try "a computer without atoll-phone" early "$c" "gnome-snapshot $NEW;" gnome-snapshot
done
[ $FAILS = 0 ] || { echo "$FAILS failed"; exit 1; }
echo "all passed"
