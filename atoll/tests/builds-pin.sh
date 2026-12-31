#!/bin/sh
# atoll-builds.pref against apt's own resolver (apt-get -s in made-up roots: nothing installed, no root, no network):
# Atoll's archive wins over Debian's newer versions and over VibeOS's 1001 pin for the packages the file names, and
# for no others; VibeOS's own packages stay at the version installed.
#
# builds-pin.sh [DIR]  DIR has atoll-builds.pref (archive/ next to tests/ by default). VibeOS's vibeos-builds.pref
#                      comes from VIBEOS_PREF (../../archive/ in the tree by default); where it is not there (a source
#                      package of atoll/ alone) the cases that need it are skipped.
set -eu

here=$(cd "$(dirname "$0")" && pwd)
src=${1:-$here/../archive}
PREF=$src/atoll-builds.pref
VIBEOS=${VIBEOS_PREF:-$here/../../archive/vibeos-builds.pref}
[ -r "$PREF" ] || { echo "no $PREF" >&2; exit 1; }

t=$(mktemp -d "${TMPDIR:-/tmp}/atoll-pin.XXXXXX")
trap 'rm -rf "$t"' EXIT
FAILS=0
ok() { echo "  ok: $*"; }
bad() { echo "  FAIL: $*"; FAILS=$((FAILS + 1)); }
want() { [ "$2" = "$3" ] && ok "$1: ${3:-nothing}" || bad "$1: got '$2', want '$3'"; }

LC=0.7.2-1+surya21+fajita14
NM=1.58.1-1+fajita1
MM=1.24.2-2+atoll3
GC=51.1-1+b1+atoll14
CA=51.0-1+b1+atoll5
JS=1.90.1-1+atoll2
CO=51.0-1+b1+atoll7
EP=51.3-1+atoll7
NA=51.0.1-3+atoll6
VT=0.84.3-2+atoll1
KG=51.0-2+atoll3
PG=51.0-2+atoll2
WK=2.54.5-1
NEO=2.54.3-1+neo6
echo "atoll-builds.pref ($PREF)"

# repo NAME [ORIGIN] PACKAGE=VERSION...: a flat repository, SUITE its suite (no files: apt-get -s needs none)
repo() {
	r=$t/repo-$1; origin=${2:-}; shift 2; mkdir -p "$r"
	for pv; do
		printf 'Package: %s\nVersion: %s\nArchitecture: arm64\nMaintainer: t <t@example.org>\nFilename: ./%s_%s_arm64.deb\nSize: 1\nSHA256: %s\nDescription: t\n\n' \
			"${pv%%=*}" "${pv#*=}" "${pv%%=*}" "${pv#*=}" 0000000000000000000000000000000000000000000000000000000000000000 >> "$r/Packages"
	done
	(cd "$r" && apt-ftparchive ${origin:+-o APT::FTPArchive::Release::Origin=$origin} ${SUITE:+-o APT::FTPArchive::Release::Suite=$SUITE} release . > Release)
}
SUITE=unstable
repo debian Debian libcamera0.7=0.7.2-1 libcamera0.7=0.7.3-1 network-manager=1.58.1-1 network-manager=1.58.2-1 \
	libnm0=1.58.1-1 libnm0=1.58.2-1 modemmanager=1.24.2-2 modemmanager=1.24.2-3 gnome-calls=51.1-1 gnome-calls=51.1-1+b1 gnome-calls=51.1-1+b2 gnome-calendar=51.0-1+b1 gnome-calendar=51.0-1+b2 gjs=1.90.2-1 libgjs0=1.90.2-1 libmutter-51-0=51.0-3 libmutter-51-0=51.0-4 \
	libwebkitgtk-6.0-4="$WK" libjavascriptcoregtk-6.0-1="$WK"
repo debian Debian gnome-contacts=51.0-1+b1 gnome-contacts=51.0-1+b2
repo debian Debian epiphany-browser=51.3-1+b1 epiphany-browser-data=51.3-1
repo debian Debian nautilus=51.0.1-3+b1 nautilus-data=51.0.1-4 libnautilus-extension4=51.0.1-3+b1
repo debian Debian libvte-2.91-gtk4-0=0.84.3-2+b1 libvte-2.91-gtk4-0=0.84.4-1
repo debian Debian gnome-console=51.0-2+b1
# the forks whose version has nothing special: Debian's next rebuild (+b1), or its next version for Architecture: all
FORKS="gnome-clocks=51.0-1+atoll11=51.0-1+b1 gnome-weather=50.0-3+atoll5=50.0-4 gnome-maps=51.2-1+atoll5=51.2-1+b1
	loupe=51.2-1+atoll4=51.2-1+b1 gnome-text-editor=51.0-1+atoll2=51.1-1 papers=51.1-2+atoll3=51.1-2+b1
	papers-common=51.1-2+atoll3=51.1-3 libppsdocument-4.0-6=51.1-2+atoll3=51.1-2+b1 libppsview-4.0-5=51.1-2+atoll3=51.1-2+b1
	gnome-software=51.1-1+next202612262219=51.1-2
	gnome-control-center=1:51.1-2+atoll14=1:51.1-2+b1
	gnome-control-center-data=1:51.1-2+atoll14=1:51.1-3"
FORKS="$FORKS gnome-snapshot=51.0-2+atoll5=51.0-2+b1
	gnome-calculator=1:51.1-1+atoll2=1:51.1-1+b1 showtime=50.1.1-1+atoll1=50.1.1-2 gnome-sound-recorder=43~beta-6+atoll1=43~beta-7
	vocalis=1.0.0+git20261226-0+atoll1=1.0.1-1 hylki=2.3.2-1+atoll1=2.3.3-1 libssc2=0.4.4-2.1+atoll1=0.4.4-2.1+b1"
for f in $FORKS; do repo debian Debian "${f%%=*}=${f##*=}"; done
AU=4.6.2-16+atoll1
IP=3.9-1+vibeos4+atoll1
repo debian Debian iio-sensor-proxy=3.9-1
repo debian Debian gnome-authenticator=4.6.2-16+b1
repo debian Debian xdg-desktop-portal-gnome=51.0-2+b1 xdg-desktop-portal-gnome=51.1-1
# a version after Debian's rebuild, as AGENTS.md has it for new builds (gjs-tests stands for any pinned package)
RB=51.0-1+b1+atoll3
repo debian Debian gjs-tests=51.0-1+b1 gjs-tests=51.0-1+b2
SUITE=experimental
repo experimental Debian libwebkitgtk-6.0-4=2.55.1-1 libjavascriptcoregtk-6.0-1=2.55.1-1
SUITE=
repo atoll Atoll libcamera0.7="$LC" network-manager="$NM" libnm0="$NM" modemmanager="$MM" gnome-calls="$GC" gnome-calendar="$CA" gjs="$JS" libgjs0="$JS" atoll-session=0.1.3
repo vibeos VibeOS modemmanager=1.24.2-2+surya12 libmutter-51-0=51.0-3+gp1 libmutter-51-0=51.0-3+gp2 libmutter-51-0=51.0-5+gp1 \
	gnome-shell-extension-vibeos=1:0.2.1 vibeos-launcher=1:0.1.8 vibeos-launcher=1:0.2.1 libvibeos-speech-1-0=1:0.2.1 \
	libwebkitgtk-6.0-4="$NEO" libjavascriptcoregtk-6.0-1="$NEO" \
	libwebkitgtk-6.0-4=2.54.9-1+neo7 libjavascriptcoregtk-6.0-1=2.54.9-1+neo7
repo atoll Atoll gnome-contacts="$CO"
repo atoll Atoll epiphany-browser="$EP" epiphany-browser-data="$EP"
repo atoll Atoll nautilus="$NA" nautilus-data="$NA" libnautilus-extension4="$NA"
repo atoll Atoll libvte-2.91-gtk4-0="$VT"
repo atoll Atoll gnome-console="$KG"
for f in $FORKS; do repo atoll Atoll "${f%=*}"; done
repo atoll Atoll xdg-desktop-portal-gnome="$PG"
repo atoll Atoll gjs-tests="$RB"
repo atoll Atoll gnome-authenticator="$AU" iio-sensor-proxy="$IP"
repo vibeos VibeOS iio-sensor-proxy=3.9-1+vibeos4 iio-sensor-proxy=3.9-1+vibeos5
mkdir -p "$t/lists/partial"
for n in debian experimental atoll vibeos; do printf 'deb [trusted=yes] file:%s ./\n' "$t/repo-$n"; done > "$t/sources.list"

# root NAME [pref...]: a made-up root whose status holds what status() puts there, with the given preference files
root() {
	d=$t/root-$1; shift; mkdir -p "$d/prefs" "$d/empty" "$d/cache/archives/partial" "$d/admin/updates" "$d/admin/info"
	: > "$d/admin/status"
	for f; do cp "$f" "$d/prefs/"; done
	cat > "$d/apt.conf" <<-A
	Dir "$d/"; Dir::State "$d/"; Dir::State::lists "$t/lists/"; Dir::State::status "$d/admin/status";
	Dir::State::extended_states "$d/extended_states"; Dir::Cache "$d/cache/"; Dir::Etc "$d/";
	Dir::Etc::sourcelist "$t/sources.list"; Dir::Etc::sourceparts "$d/empty"; Dir::Etc::preferences "$d/empty/none";
	Dir::Etc::preferencesparts "$d/prefs"; Dir::Etc::parts "$d/empty"; Dir::Log "$d/";
	APT::Architecture "arm64"; APT::Architectures { "arm64"; }; Acquire::Languages "none"; Debug::NoLocking "true";
	APT::Sandbox::User "root";
	A
}
# status NAME STATE PACKAGE VERSION: the package is installed in root NAME, STATE "hold" or "install"
status() {
	printf 'Package: %s\nStatus: %s ok installed\nPriority: optional\nSection: libs\nArchitecture: arm64\nMaintainer: t <t@example.org>\nVersion: %s\nDescription: t\n\n' \
		"$3" "$2" "$4" >> "$t/root-$1/admin/status"
}
# upgrade NAME: what apt-get -s full-upgrade installs, "PACKAGE VERSION;" each, sorted
upgrade() {
	APT_CONFIG=$t/root-$1/apt.conf apt-get -s -q full-upgrade 2> "$t/root-$1/err" > "$t/root-$1/out" || { bad "$1: apt-get exit $?"; cat "$t/root-$1/err"; }
	sed -n 's/^Inst \([^ ]*\) \[[^]]*\] (\([^ ]*\) .*/\1 \2/p' "$t/root-$1/out" | sort | tr '\n' ';'
}

root lists
APT_CONFIG=$t/root-lists/apt.conf apt-get -q update > "$t/update.log" 2>&1 || { cat "$t/update.log"; exit 1; }
APT_CONFIG=$t/root-lists/apt.conf apt-cache policy atoll-session > /dev/null
root plain "$PREF"
APT_CONFIG=$t/root-plain/apt.conf apt-cache policy libcamera0.7 atoll-session > "$t/policy" 2> "$t/policy.err"
[ ! -s "$t/policy.err" ] && ok "apt reads atoll-builds.pref without a warning" || { bad "apt warns about the pin:"; cat "$t/policy.err"; }
grep -F " $LC 1002" "$t/policy" > /dev/null && ok "Atoll's libcamera0.7 at 1002" || { bad "libcamera0.7 $LC is not at 1002"; cat "$t/policy"; }
grep -F " 0.7.3-1 500" "$t/policy" > /dev/null && ok "Debian's newer libcamera0.7 at 500" || bad "Debian's 0.7.3-1 is not at 500"
grep -F " 0.1.3 500" "$t/policy" > /dev/null && ok "atoll-session, not named in the file, stays at 500" || { bad "atoll-session is not at 500"; cat "$t/policy"; }

root lc-old "$PREF"; status lc-old install libcamera0.7 0.7.2-1
want "Debian's libcamera0.7 0.7.2-1 installed" "$(upgrade lc-old)" "libcamera0.7 $LC;"
root lc-new "$PREF"; status lc-new install libcamera0.7 0.7.3-1
want "Debian's newer 0.7.3-1 installed: back to Atoll's" "$(upgrade lc-new)" "libcamera0.7 $LC;"
root lc-ours "$PREF"; status lc-ours install libcamera0.7 "$LC"
want "Atoll's build installed" "$(upgrade lc-ours)" ""
root lc-held "$PREF"; status lc-held hold libcamera0.7 "$LC"
want "Atoll's build installed and held (the 6T today)" "$(upgrade lc-held)" ""
root lc-nopref; status lc-nopref install libcamera0.7 0.7.2-1
want "without the file Debian's newer version wins (why the file)" "$(upgrade lc-nopref)" "libcamera0.7 0.7.3-1;"
root nm-new "$PREF"; status nm-new install network-manager 1.58.2-1; status nm-new install libnm0 1.58.2-1
want "Debian's newer network-manager and libnm0 installed" "$(upgrade nm-new)" "libnm0 $NM;network-manager $NM;"
root nm-nopref; status nm-nopref install network-manager 1.58.1-1; status nm-nopref install libnm0 1.58.1-1
want "network-manager without the file" "$(upgrade nm-nopref)" "libnm0 1.58.2-1;network-manager 1.58.2-1;"
root mm-new "$PREF"; status mm-new install modemmanager 1.24.2-3
want "Debian's newer modemmanager installed: back to Atoll's" "$(upgrade mm-new)" "modemmanager $MM;"
root mm-nopref; status mm-nopref install modemmanager 1.24.2-2
want "modemmanager without the file: Debian's newer 1.24.2-3" "$(upgrade mm-nopref)" "modemmanager 1.24.2-3;"
root gc-deb "$PREF"; status gc-deb install gnome-calls 51.1-1+b1
want "Debian's binNMU gnome-calls 51.1-1+b1 installed (the rc3 image): Atoll's" "$(upgrade gc-deb)" "gnome-calls $GC;"
root gc-nopref; status gc-nopref install gnome-calls "$GC"
want "gnome-calls without the file: a +b2 of Debian's would replace Atoll's (why the pin)" "$(upgrade gc-nopref)" "gnome-calls 51.1-1+b2;"
root ca-deb "$PREF"; status ca-deb install gnome-calendar 51.0-1+b1
want "Debian's binNMU gnome-calendar 51.0-1+b1 installed: Atoll's" "$(upgrade ca-deb)" "gnome-calendar $CA;"
root ca-nopref; status ca-nopref install gnome-calendar "$CA"
want "gnome-calendar without the file: a +b2 of Debian's would replace Atoll's (why the pin)" "$(upgrade ca-nopref)" "gnome-calendar 51.0-1+b2;"
root js-new "$PREF"; status js-new install gjs 1.90.2-1; status js-new install libgjs0 1.90.2-1
want "Debian's newer gjs, without the deadlock's fix, installed: back to Atoll's" "$(upgrade js-new)" "gjs $JS;libgjs0 $JS;"
root js-nopref; status js-nopref install gjs "$JS"; status js-nopref install libgjs0 "$JS"
want "gjs without the file: Debian's 1.90.2-1 (why the pin)" "$(upgrade js-nopref)" "gjs 1.90.2-1;libgjs0 1.90.2-1;"
root co-deb "$PREF"; status co-deb install gnome-contacts 51.0-1+b1
want "Debian's binNMU gnome-contacts 51.0-1+b1 installed: Atoll's" "$(upgrade co-deb)" "gnome-contacts $CO;"
root co-nopref; status co-nopref install gnome-contacts "$CO"
want "gnome-contacts without the file: a +b2 of Debian's would replace Atoll's (why the pin)" "$(upgrade co-nopref)" "gnome-contacts 51.0-1+b2;"
root ep-deb "$PREF"; status ep-deb install epiphany-browser 51.3-1; status ep-deb install epiphany-browser-data 51.3-1
want "Debian's epiphany-browser 51.3-1 installed: Atoll's, with its data" "$(upgrade ep-deb)" "epiphany-browser $EP;epiphany-browser-data $EP;"
root ep-nopref; status ep-nopref install epiphany-browser "$EP"; status ep-nopref install epiphany-browser-data "$EP"
want "epiphany-browser without the file: a +b1 of Debian's would replace Atoll's (why the pin)" "$(upgrade ep-nopref)" "epiphany-browser 51.3-1+b1;"
na() { for p in nautilus nautilus-data libnautilus-extension4; do status "$1" install $p "$2"; done; }
root na-deb "$PREF"; na na-deb 51.0.1-3
want "Debian's nautilus 51.0.1-3 installed: Atoll's, with its data and library" "$(upgrade na-deb)" "libnautilus-extension4 $NA;nautilus $NA;nautilus-data $NA;"
root na-ours "$PREF"; na na-ours "$NA"
want "Atoll's nautilus installed: it stays" "$(upgrade na-ours)" ""
root na-nopref; na na-nopref "$NA"
want "nautilus without the file: Debian's (why the pin)" "$(upgrade na-nopref)" "libnautilus-extension4 51.0.1-3+b1;nautilus 51.0.1-3+b1;nautilus-data 51.0.1-4;"
root vt-deb "$PREF"; status vt-deb install libvte-2.91-gtk4-0 0.84.4-1
want "Debian's newer VTE, deaf to a finger, installed: back to Atoll's" "$(upgrade vt-deb)" "libvte-2.91-gtk4-0 $VT;"
root vt-nopref; status vt-nopref install libvte-2.91-gtk4-0 "$VT"
want "VTE without the file: Debian's 0.84.4-1 (why the pin)" "$(upgrade vt-nopref)" "libvte-2.91-gtk4-0 0.84.4-1;"
root kg-deb "$PREF"; status kg-deb install gnome-console 51.0-2
want "Debian's gnome-console 51.0-2 installed: Atoll's" "$(upgrade kg-deb)" "gnome-console $KG;"
root kg-nopref; status kg-nopref install gnome-console "$KG"
want "gnome-console without the file: a +b1 of Debian's would replace Atoll's (why the pin)" "$(upgrade kg-nopref)" "gnome-console 51.0-2+b1;"
root pg-deb "$PREF"; status pg-deb install xdg-desktop-portal-gnome 51.1-1
want "Debian's newer xdg-desktop-portal-gnome, too wide for a phone, installed: back to Atoll's" "$(upgrade pg-deb)" "xdg-desktop-portal-gnome $PG;"
root pg-nopref; status pg-nopref install xdg-desktop-portal-gnome "$PG"
want "xdg-desktop-portal-gnome without the file: Debian's 51.1-1 (why the pin)" "$(upgrade pg-nopref)" "xdg-desktop-portal-gnome 51.1-1;"

for f in $FORKS; do
	p=${f%%=*} deb=${f##*=} our=${f%=*}; our=${our#*=}
	root "$p-ours" "$PREF"; status "$p-ours" install "$p" "$our"
	want "Atoll's $p $our installed: it stays, $deb does not come" "$(upgrade "$p-ours")" ""
	root "$p-nopref"; status "$p-nopref" install "$p" "$our"
	want "$p without the file: Debian's $deb (why the pin)" "$(upgrade "$p-nopref")" "$p $deb;"
done

for v in 3.9-1 3.9-1+vibeos4; do
	root "ip-$v" "$PREF"; status "ip-$v" install iio-sensor-proxy "$v"
	want "iio-sensor-proxy $v installed: Atoll's, not VibeOS's +vibeos5" "$(upgrade "ip-$v")" "iio-sensor-proxy $IP;"
	dpkg --compare-versions "$IP" gt "$v" && ok "as an upgrade, which unattended-upgrades needs" || bad "$IP is not newer than $v"
done
root ip-ours "$PREF"; status ip-ours install iio-sensor-proxy "$IP"
want "Atoll's iio-sensor-proxy installed: it stays" "$(upgrade ip-ours)" ""
root ip-nopref; status ip-nopref install iio-sensor-proxy "$IP"
want "iio-sensor-proxy without the file: VibeOS's +vibeos5 (why the pin)" "$(upgrade ip-nopref)" "iio-sensor-proxy 3.9-1+vibeos5;"

root au "$PREF"; status au install gnome-authenticator "$AU"
want "gnome-authenticator has no pin on purpose: a rebuild of Debian's comes" "$(upgrade au)" "gnome-authenticator 4.6.2-16+b1;"

for v in 51.0-1+b1 51.0-1+atoll2; do
	root "rb-$v" "$PREF"; status "rb-$v" install gjs-tests "$v"
	want "$v installed: $RB comes" "$(upgrade "rb-$v")" "gjs-tests $RB;"
	dpkg --compare-versions "$RB" gt "$v" && ok "as an upgrade, which unattended-upgrades needs" || bad "$RB is not newer than $v"
done
root rb-ours "$PREF"; status rb-ours install gjs-tests "$RB"
want "$RB installed: it stays, Debian's 51.0-1+b2 does not come" "$(upgrade rb-ours)" ""
root rb-nopref; status rb-nopref install gjs-tests "$RB"
want "without the file: Debian's next rebuild (why the pin)" "$(upgrade rb-nopref)" "gjs-tests 51.0-1+b2;"

root mu-held "$PREF"; status mu-held hold libmutter-51-0 51.0-3+gp1
want "VibeOS's mutter +gp1 held: the hold stays until it is lifted" "$(upgrade mu-held)" ""
root mu "$PREF"; status mu install libmutter-51-0 51.0-3+gp1
want "mutter +gp1 not held: Debian's 51.0-4, not VibeOS's +gp2" "$(upgrade mu)" "libmutter-51-0 51.0-4;"
root mu-new "$PREF"; status mu-new install libmutter-51-0 51.0-5+gp1
want "mutter +gp1 newer than Debian's: no downgrade" "$(upgrade mu-new)" ""
root mu-deb "$PREF"; status mu-deb install libmutter-51-0 51.0-4
want "Debian's mutter installed: it stays, VibeOS's 51.0-5+gp1 does not come" "$(upgrade mu-deb)" ""
root mu-nopref; status mu-nopref install libmutter-51-0 51.0-4
want "mutter without the file: VibeOS's 51.0-5+gp1 (why the pin)" "$(upgrade mu-nopref)" "libmutter-51-0 51.0-5+gp1;"

# VibeOS's own packages: what the phone has stays, nothing newer and nothing new comes from VibeOS's archive
root vo "$PREF"; status vo install gnome-shell-extension-vibeos 1:0.1.8; status vo install vibeos-launcher 1:0.1.8
want "VibeOS 0.1.8 installed, the archive offers 0.2.1: it stays at 0.1.8" "$(upgrade vo)" ""
APT_CONFIG=$t/root-vo/apt.conf apt-get -s -q install libvibeos-speech-1-0 > /dev/null 2>&1 &&
	bad "a package new from VibeOS's archive installs" || ok "a package new from VibeOS's archive does not install"
root vo-nopref; status vo-nopref install gnome-shell-extension-vibeos 1:0.1.8; status vo-nopref install vibeos-launcher 1:0.1.8
want "VibeOS 0.1.8 without the file: 0.2.1 (why the pin)" "$(upgrade vo-nopref)" \
	"gnome-shell-extension-vibeos 1:0.2.1;vibeos-launcher 1:0.2.1;"

# GTK has no pin on purpose: Atoll's build (+atollN) comes over Debian's same version by its number, and whatever is newer
# of Debian's, a rebuild (+b1) too, replaces it. So it never keeps a security fix or an upgrade out. Archives of its own,
# with the dependencies as Debian's packages have them.
GT=4.24.1+ds-1+atoll2
# gtk REPO ORIGIN VERSION [VERSION of the packages for all architectures] [libadwaita's VERSION and the GTK it needs]
gtk() {
	r=$t/repo-$1; mkdir -p "$r"; all=${4:-$3}
	{
		pkg libgtk-4-common "$all" all ""
		pkg libgtk-4-1 "$3" arm64 "libgtk-4-common (>= ${3%-*})"
		pkg libgtk-4-bin "$3" arm64 "libgtk-4-1 (>= $3)"
		pkg gir1.2-gtk-4.0 "$3" arm64 "libgtk-4-1 (>= 4.23.2)"
		pkg libgtk-4-dev "$3" arm64 "libgtk-4-1 (= $3), libgtk-4-common, gir1.2-gtk-4.0 (= $3)"
		[ -z "${5:-}" ] || pkg libadwaita-1-0 "$5" arm64 "libgtk-4-1 (>= $6)"
	} > "$r/Packages"
	(cd "$r" && rm -f Release && apt-ftparchive -o APT::FTPArchive::Release::Origin="$2" -o APT::FTPArchive::Release::Suite=unstable release . > "$t/Release" && mv "$t/Release" .)
}
pkg() {
	printf 'Package: %s\nVersion: %s\nArchitecture: %s\nMaintainer: t <t@example.org>\n%sFilename: ./%s_%s.deb\nSize: 1\nSHA256: %064d\nDescription: t\n\n' \
		"$1" "$2" "$3" "${4:+Depends: $4
}" "$1" "$2" 0
}
# gtkroot NAME VERSION [VERSION for all]: a phone with these packages, and lists of its own
gtkroot() {
	root "$1" "$PREF"
	sed -i "s|$t/lists/|$t/lists-gtk/|; s|$t/sources.list|$t/sources-gtk.list|" "$t/root-$1/apt.conf"
	{
		pkg libgtk-4-common "${3:-$2}" all ""
		pkg libgtk-4-1 "$2" arm64 "libgtk-4-common (>= ${2%-*})"
		pkg libgtk-4-bin "$2" arm64 "libgtk-4-1 (>= $2)"
		pkg gir1.2-gtk-4.0 "$2" arm64 "libgtk-4-1 (>= 4.23.2)"
		pkg libgtk-4-dev "$2" arm64 "libgtk-4-1 (= $2), libgtk-4-common, gir1.2-gtk-4.0 (= $2)"
		pkg libadwaita-1-0 1.10.1-1 arm64 "libgtk-4-1 (>= 4.23.1)"
	} | sed '/^Filename\|^Size\|^SHA256/d; s/^Version:/Status: install ok installed\n&/' > "$t/root-$1/admin/status"
	mkdir -p "$t/lists-gtk/partial"
	APT_CONFIG=$t/root-$1/apt.conf apt-get -q update > "$t/update.log" 2>&1 || { cat "$t/update.log"; exit 1; }
}
# all of them, at VERSION and VERSION for all
gtkset() { echo "gir1.2-gtk-4.0 $1;libgtk-4-1 $1;libgtk-4-bin $1;${2:+libgtk-4-common $2;}libgtk-4-dev $1;"; }
# whole NAME: nothing kept back, nothing removed
whole() {
	! grep -qE 'kept back|REMOVED|^Remv' "$t/root-$1/out" && ok "$1: nothing kept back or removed" || { bad "$1: kept back or removed"; cat "$t/root-$1/out"; }
}
printf 'deb [trusted=yes] file:%s ./\ndeb [trusted=yes] file:%s ./\n' "$t/repo-gtk-debian" "$t/repo-gtk-atoll" > "$t/sources-gtk.list"
gtk gtk-atoll Atoll "$GT"
gtk gtk-debian Debian 4.24.1+ds-1 "" 1.10.1-1 4.23.1
gtkroot gt-same 4.24.1+ds-1
want "Debian's GTK 4.24.1+ds-1 installed: Atoll's, all of its packages" "$(upgrade gt-same)" "$(gtkset $GT $GT)"
whole gt-same
gtkroot gt-ours "$GT"
want "Atoll's GTK installed: it stays" "$(upgrade gt-ours)" ""
gtk gtk-debian Debian 4.24.1+ds-1+b1 4.24.1+ds-1 1.10.1-1 4.23.1
gtkroot gt-nmu "$GT"
want "a rebuild of Debian's replaces Atoll's GTK" "$(upgrade gt-nmu)" "$(gtkset 4.24.1+ds-1+b1)"
whole gt-nmu
gtk gtk-debian Debian 4.25.1+ds-1 "" 1.11.0-1 4.25.0
gtkroot gt-new "$GT"
want "a newer GTK of Debian's, and a libadwaita that needs it, replace Atoll's" "$(upgrade gt-new)" \
	"$(echo "$(gtkset 4.25.1+ds-1 4.25.1+ds-1)libadwaita-1-0 1.11.0-1;" | tr ';' '\n' | sort | sed '/^$/d' | tr '\n' ';')"
whole gt-new

if [ -r "$VIBEOS" ]; then
	root both "$VIBEOS" "$PREF"; status both install libcamera0.7 0.7.2-1; status both install modemmanager 1.24.2-2
	status both install network-manager 1.58.1-1
	want "with VibeOS's pin too: Atoll's builds, ModemManager among them" "$(upgrade both)" \
		"libcamera0.7 $LC;modemmanager $MM;network-manager $NM;"
	root both-mm "$VIBEOS" "$PREF"; status both-mm install modemmanager 1.24.2-2+surya12
	want "VibeOS's ModemManager +surya12 installed: Atoll's over VibeOS's pin" "$(upgrade both-mm)" "modemmanager $MM;"
	root both-vo "$VIBEOS" "$PREF"; status both-vo install vibeos-launcher 1:0.1.8
	want "with VibeOS's pin too: VibeOS stays at 0.1.8" "$(upgrade both-vo)" ""

	# WebKitGTK: Debian's over VibeOS's pin, once the hold is gone
	WKUP="libjavascriptcoregtk-6.0-1 $WK;libwebkitgtk-6.0-4 $WK;"
	wk() { for p in libwebkitgtk-6.0-4 libjavascriptcoregtk-6.0-1; do status "$1" "$2" $p "$3"; done; }
	root wk "$VIBEOS" "$PREF"; wk wk install "$NEO"
	want "VibeOS's WebKitGTK +neo6 installed: sid's, not VibeOS's newer +neo7 nor experimental's" "$(upgrade wk)" "$WKUP"
	root wk-deb "$VIBEOS" "$PREF"; wk wk-deb install "$WK"
	want "Debian's WebKitGTK installed: it stays" "$(upgrade wk-deb)" ""
	root wk-nopref "$VIBEOS"; wk wk-nopref install "$WK"
	want "WebKitGTK without the file: VibeOS's (why the pin)" "$(upgrade wk-nopref)" \
		"libjavascriptcoregtk-6.0-1 2.54.9-1+neo7;libwebkitgtk-6.0-4 2.54.9-1+neo7;"

	# a phone with +neo6 held: atoll-archive-keyring's postinst starts VibeOS's vibeos-unhold-builds, then the upgrade.
	# systemd-run is a stand-in that runs the command, apt-mark one that edits the made-up status
	root wk-held "$VIBEOS" "$PREF"; wk wk-held hold "$NEO"; status wk-held hold libmutter-51-0 51.0-3+gp1
	status wk-held hold gnome-calls 51.1-1
	want "+neo6 held: nothing comes before the hold is lifted" "$(upgrade wk-held)" ""
	mkdir -p "$t/bin"
	printf '#!/bin/sh\nexec /usr/bin/dpkg-query --admindir="%s" "$@"\n' "$t/root-wk-held/admin" > "$t/bin/dpkg-query"
	cat > "$t/bin/apt-mark" <<-S
	#!/bin/sh
	[ "\$1" = unhold ] || exit 1; shift
	for p; do sed -i "/^Package: \$p\$/,/^\$/s/^Status: hold /Status: install /" "$t/root-wk-held/admin/status"; done
	S
	cat > "$t/bin/systemd-run" <<-'S'
	#!/bin/sh
	while case ${1:-} in --*) true ;; *) false ;; esac; do
		case $1 in --setenv=*) export "${1#--setenv=}" ;; esac
		shift
	done
	exec "$@"
	S
	cp "$here/../../archive/vibeos-unhold-builds" "$t/bin/unhold"; chmod 755 "$t/bin"/*
	sed -e "s|/usr/libexec/vibeos-archive-keyring/vibeos-unhold-builds|$t/bin/unhold|" -e "s|/run/systemd/system|$t/bin|" \
		-e "s|/etc/apt/preferences.d|$t/root-wk-held/prefs|" \
		"$here/../debian/atoll-archive-keyring.postinst" > "$t/postinst"
	PATH="$t/bin:$PATH" VIBEOS_UNHOLD_TRIES=1 sh "$t/postinst" configure 0.1.30 ||
		bad "atoll-archive-keyring's postinst: exit $?"
	want "+neo6 and mutter +gp1 held, after the postinst: sid's; a hold on Debian's version stays" "$(upgrade wk-held)" \
		"libjavascriptcoregtk-6.0-1 $WK;libmutter-51-0 51.0-4;libwebkitgtk-6.0-4 $WK;"
	rm "$t/bin/unhold"
	PATH="$t/bin:$PATH" sh "$t/postinst" configure "" && ok "the postinst without VibeOS's helper (a computer)" ||
		bad "the postinst fails without VibeOS's helper"
else
	echo "  skipped: no VibeOS pin at $VIBEOS"
fi

[ $FAILS = 0 ] || { echo "$FAILS failed"; exit 1; }
echo "all passed"
