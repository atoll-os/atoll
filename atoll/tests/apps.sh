#!/bin/sh
# apps.sh [--apt]: GNOME's apps in the Atoll session. The role table (session/apps), atoll-apps' Depends in
# debian/control and the image kit's removal list agree; atoll-hide-replaced-apps on a made-up /usr/share/applications
# shows GNOME's app of a switched role and leaves VibeOS's shown, writes the default apps, and touches no role that is
# "later" and no file it did not write; /etc/profile.d/atoll-data-dirs.sh puts /usr/share/atoll first in the Atoll
# session only, in either order with VibeOS's vibeos-data-dirs.sh. No network.
# --apt (Debian sid with apt lists): atoll-apps' packages exist, and none needs a package the VibeOS list removes.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
root=$here/../..
table=$here/../session/apps
ctl=$here/../debian/control
FAILS=0
ok() { echo "  ok: $*"; }
fail() { echo "  FAIL: $*"; FAILS=$((FAILS + 1)); }
check() { if eval "$2"; then ok "$1"; else fail "$1"; fi; }
field() { awk -v p="$1" -v f="$2" '$1=="Package:"{c=($2==p)} c&&$1==f":"{v=$0; sub(/^[^:]*: */,"",v); while((getline l)>0 && l ~ /^[ \t]/){sub(/^[ \t]+/,"",l); v=v" "l} print v; exit}' "$ctl"; }
t=$(mktemp -d)
trap 'rm -rf "$t"' EXIT

rows() { sed 's/#.*//' "$table" | awk -v s="$1" '$2 == s'; }
# the table: one line per package of a "switch" row (the first is the app's, the rest companions)
{ rows switch; rows viewer; } | awk '{ n = split($3, p, ","); for (i = 1; i <= n; i++) print p[i] }' | sort -u > "$t/switched"
rows viewer | awk '{ print $3 }' | sort -u > "$t/viewers"
rows switch | awk '{ n = split($3, p, ","); print p[1] }' | sort -u > "$t/apps"

echo "the role table:"
bad=$(sed 's/#.*//' "$table" | awk 'NF && $1 != "hide" && (NF != 6 || ($2 != "switch" && $2 != "viewer" && $2 != "later"))')
[ -z "$bad" ] && ok "every row has six columns and the state switch, viewer or later" || fail "malformed rows: $bad"
bad=$(sed 's/#.*//' "$table" | awk '$1 == "hide" && NF != 2')
[ -z "$bad" ] && ok "every hide line names one role" || fail "malformed hide lines: $bad"
for r in $(sed 's/#.*//' "$table" | awk '$1 == "hide" { print $2 }'); do
	[ "$(rows switch | awk -v r=$r '$1 == r' | wc -l)" = 1 ] && ok "$r (hidden) is a switched role" || fail "$r is hidden but not a switch row"
done
for r in settings software; do
	[ "$(sed 's/#.*//' "$table" | awk -v r=$r '$1 == "hide" && $2 == r' | wc -l)" = 1 ] && ok "VibeOS's $r app is hidden in the Atoll session" || fail "no hide line for $r"
done
dup=$(sed 's/#.*//' "$table" | awk '$1 != "hide" && NF {print $1}' | sort | uniq -d)
[ -z "$dup" ] && ok "every role once" || fail "twice: $dup"
[ "$(rows switch | awk '$4 == "org.gnome.Epiphany.desktop"' | wc -l)" = 1 ] && ok "Epiphany is the browser" || fail "no browser row for Epiphany"
rows switch | awk '$1 == "browser" {print $6}' | tr , '\n' | sort | tr '\n' ' ' | grep -qx 'text/html x-scheme-handler/http x-scheme-handler/https ' &&
	ok "the browser is the default for text/html, http and https" || fail "the browser's default types"

echo "debian/control:"
# Atoll's forks: the Depends names a version of Atoll's, which Debian's lacks. It follows Atoll's archive (image CI
# installs from there), so build.sh's VERSION may be newer, never older; the image installs what the archive has
while read -r p dir; do
	want=$(sed -nE "s/^(Depends:)? +$p \(>= ([^)]*\+atoll[0-9]+)\),$/\2/p" "$ctl")
	[ -n "$want" ] && ok "atoll-apps wants Atoll's $p (>= $want)" || { fail "no versioned $p Depends"; continue; }
	v=$(sed -n 's/^VERSION=//p' "$here/../$dir/build.sh")
	case $want in *:*) v=${want%%:*}:$v ;; esac
	dpkg --compare-versions "$v" ge "$want" && ok "$dir/build.sh builds $v, not older" || fail "$dir/build.sh's VERSION $v is older than the Depends $want"
	[ "$dir" = settings ] && continue # fetch.sh gets it, not archive-builds.atoll
	img=$(awk -v p="$p" '$1 == "pkg" && $2 == p { print $3 }' "$here/../image/archive-builds.atoll")
	dpkg --compare-versions "${img:-0}" ge "$want" && ok "the image has $p $img" || fail "archive-builds.atoll has $p at ${img:-no version}, atoll-apps wants $want"
done <<EOF
epiphany-browser web
gnome-calendar calendar
gnome-calls calls
gnome-clocks clocks
gnome-console console
gnome-contacts contacts
gnome-control-center settings
gnome-maps maps
gnome-weather weather
nautilus files
vocalis vocalis
EOF
[ "$(rows switch | awk '$1 == "dialer" {print $4, $6}')" = "org.gnome.Calls.desktop x-scheme-handler/tel" ] && ok "Calls is the phone, and opens tel: links" || fail "no dialer row for Calls with tel:"
[ "$(rows switch | awk '$1 == "maps" {print $4, $6}')" = "org.gnome.Maps.desktop x-scheme-handler/geo" ] && ok "GNOME Maps is the map, and opens geo: links" || fail "no maps row for GNOME Maps with geo:"
[ "$(rows viewer | awk '$1 == "messaging" {print $4, $6}')" = "eu.jumplink.curlew.desktop x-scheme-handler/sms,x-scheme-handler/smsto" ] && ok "Curlew is the default for texts (sms: and smsto: links), and can be removed alone" || fail "no messaging row for Curlew with sms: and smsto:"
# 0.4.0 is the first with SMS as a phone needs it. No fork of Atoll's, so not in the list above
want=$(sed -nE 's/^(Recommends:)? +curlew \(>= ([^)]*)\),$/\2/p' "$ctl")
dpkg --compare-versions "${want:-0}" ge 0.4.0-1 && ok "atoll-apps recommends curlew >= $want" || fail "atoll-apps recommends curlew ${want:-of any version}, not 0.4.0-1 or newer"
img=$(awk '$1 == "pkg" && $2 == "curlew" { print $3 }' "$here/../image/archive-builds.atoll")
dpkg --compare-versions "${img:-0}" ge "${want:-0.4.0-1}" && ok "the image has curlew $img" || fail "archive-builds.atoll has curlew at ${img:-no version}, atoll-apps recommends $want"
[ "$(rows viewer | awk '$1 == "mail" {print $3, $4, $6}')" = "hylki co.hyprlab.Hylki.desktop x-scheme-handler/mailto,message/rfc822" ] && ok "Hylki is the default for email (mailto: links and message files), and can be removed alone" || fail "no mail row for Hylki with mailto: and message/rfc822"
# Atoll's build: upstream's own package does not send from a phone
want=$(sed -nE 's/^(Recommends:)? +hylki \(>= ([^)]*\+atoll[0-9]+)\),$/\2/p' "$ctl")
[ -n "$want" ] && ok "atoll-apps recommends Atoll's hylki >= $want" || fail "no versioned hylki Recommends"
v=$(sed -n 's/^VERSION=//p' "$here/../hylki/build.sh")
dpkg --compare-versions "${v:-0}" ge "${want:-1}" && ok "hylki/build.sh builds $v, not older" || fail "hylki/build.sh's VERSION ${v:-(none)} is older than the Recommends $want"
img=$(awk '$1 == "pkg" && $2 == "hylki" { print $3 }' "$here/../image/archive-builds.atoll")
dpkg --compare-versions "${img:-0}" ge "${want:-1}" && ok "the image has hylki $img" || fail "archive-builds.atoll has hylki at ${img:-no version}, atoll-apps recommends $want"
[ "$(rows switch | awk '$1 == "compass" {print $3, $4, $5}')" = "atoll-compass eu.jumplink.Compass.desktop vibeos.Compass.desktop" ] && ok "Atoll's Compass has the place of VibeOS's" || fail "no compass row for atoll-compass"
[ "$(rows switch | awk '$1 == "recorder" {print $3, $4, $5}')" = "vocalis app.drey.Vocalis.desktop vibeos.Dictate.desktop" ] && ok "Vocalis has the place of VibeOS's Dictate" || fail "no recorder row for vocalis"
# no fork, so not in the list of forks above
want=$(sed -nE 's/^(Depends:)? +?atoll-compass \(>= ([^)]*)\),$/\2/p' "$ctl")
[ -n "$want" ] && ok "atoll-apps wants atoll-compass >= $want" || fail "no versioned atoll-compass Depends"
v=$(sed -n 's/^VERSION=//p' "$here/../compass/build.sh")
dpkg --compare-versions "${v:-0}" ge "${want:-1}" && ok "compass/build.sh builds $v, not older" || fail "compass/build.sh's VERSION ${v:-(none)} is older than the Depends $want"
img=$(awk '$1 == "pkg" && $2 == "atoll-compass" { print $3 }' "$here/../image/archive-builds.atoll")
dpkg --compare-versions "${img:-0}" ge "${want:-1}" && ok "the image has atoll-compass $img" || fail "archive-builds.atoll has atoll-compass at ${img:-no version}, atoll-apps wants $want"
[ "$(field atoll-apps Architecture)" = all ] && ok "atoll-apps is Architecture: all" || fail "atoll-apps is not Architecture: all"
d=$(field atoll-apps Depends | tr ',' '\n' | sed 's/^ *//; s/ *(.*//; s/ *$//' | grep -v '^\${' | sed '/^$/d' | sort -u)
for p in $(cat "$t/apps"); do
	echo "$d" | grep -qx "$p" && ok "atoll-apps depends on $p" || fail "atoll-apps does not depend on $p (switch row)"
done
extra=$(echo "$d" | grep -vxF -f "$t/apps" | tr '\n' ' ')
[ "$extra" = "firefox-esr firefox-esr-mobile-config " ] && ok "besides the apps: Firefox ESR and its mobile configuration" || fail "other Depends: $extra"
for p in $(rows later | awk '{print $3}'); do
	echo "$d" | grep -qx "$p" && fail "atoll-apps depends on $p, a later role's app" || true
done
r=$(field atoll-apps Recommends | tr ',' '\n' | sed 's/^ *//; s/ *(.*//; s/ *$//' | sed '/^$/d' | sort -u)
for p in $(cat "$t/viewers"); do
	echo "$r" | grep -qx "$p" && ok "atoll-apps recommends $p" || fail "atoll-apps does not recommend $p (viewer row)"
	cat "$here/../image/system-packages.atoll" "$here/../image/archive-builds.atoll" | grep -q "^pkg $p " && ok "the image installs $p" ||
		fail "neither system-packages.atoll nor archive-builds.atoll has $p: system.sh installs no Recommends"
done
extra=$(echo "$r" | grep -vxF -f "$t/viewers" | tr '\n' ' ')
[ "$extra" = "gstreamer1.0-libav " ] && ok "besides the viewers: gstreamer1.0-libav" || fail "other Recommends: $extra"
n=$(grep -E '^(Depends|Recommends|Suggests|Pre-Depends):' -A8 "$ctl" | grep -c 'atoll-apps' || true)
[ "$n" -eq 0 ] && ok "nothing depends on atoll-apps" || fail "something names atoll-apps in a relation"
case "$(field atoll-session Depends)" in *atoll-apps*) fail "atoll-session depends on atoll-apps" ;; *) ok "atoll-session does not depend on it" ;; esac
grep -qx 'session/apps usr/share/atoll' "$here/../debian/atoll-session.install" &&
	grep -qx 'session/atoll-hide-replaced-apps usr/libexec' "$here/../debian/atoll-session.install" &&
	grep -qx 'session/atoll-data-dirs.sh etc/profile.d' "$here/../debian/atoll-session.install" &&
	ok "atoll-session installs the table, the script and the profile.d file" || fail "atoll-session.install lacks one of them"
grep -qx 'interest-noawait /usr/share/applications' "$here/../debian/atoll-session.triggers" && ok "the trigger on /usr/share/applications" || fail "no trigger"

echo "the image kit:"
sh "$here/../image/make-kit.sh" "$t/kit"
l=$t/kit/ourapps-remove
for p in $(cat "$t/switched"); do
	grep -qx "$p" "$l" && fail "$p is still on the removal list" || true
done
ok "no package of a switched role is on the removal list"
for p in $(rows later | awk '$3 != "-" {print $3}'); do
	if grep -qx "$p" "$root/image/kit/ourapps-remove"; then
		grep -qx "$p" "$l" && ok "$p (a later role) is still removed" || fail "$p (a later role) is no longer removed"
	fi
done
want=$(grep -cxF -f "$t/switched" "$root/image/kit/ourapps-remove" || true)
got=$(diff "$root/image/kit/ourapps-remove" "$l" | grep -c '^<' || true)
[ "$got" -eq "$want" ] && ok "$got lines fewer than VibeOS's list, the table's packages on it" || fail "$got lines differ, the table names $want of them"
diff "$root/image/kit/ourapps-remove" "$l" | grep -c '^>' | grep -qx 0 && ok "nothing added to the list" || fail "lines added"
echo "$want" > "$t/want"
# not EXTRA_DEBS: build-system.sh refuses gnome-control-center, which atoll-apps depends on; system.sh installs late/ after it
grep -q 'dl late "atoll-apps' "$here/../image/fetch.sh" && grep -q '/tmp/late/atoll-apps_' "$here/../image/system.sh" &&
	ok "fetch.sh brings atoll-apps into late/, system.sh installs it with GNOME Settings after build-system.sh" || fail "atoll-apps is not fetched into late/ or not installed by system.sh"
grep -q 'for p in atoll-apps ' "$here/../image/fetch.sh" && fail "atoll-apps is in EXTRA_DEBS again, where build-system.sh would remove GNOME Settings' dependency" || ok "atoll-apps is not in EXTRA_DEBS"

echo "atoll-hide-replaced-apps:"
A=$t/apps-dir D=$t/atoll
mkdir -p "$A"
entry() { printf '[Desktop Entry]\nName=%s\nExec=%s\nNoDisplay=false\n%s\n[Desktop Action x]\nName=X\nNoDisplay=false\nExec=%s\n' "$1" "$2" "${3:+MimeType=$3}" "$2"; }
entry Web epiphany 'text/html;x-scheme-handler/http;x-scheme-handler/https;' > "$A/org.gnome.Epiphany.desktop"
entry Browser vibeos-browser 'text/html;x-scheme-handler/http;' > "$A/vibeos.Browser.desktop"
entry Files nautilus 'inode/directory;' > "$A/org.gnome.Nautilus.desktop"
entry Files vibeos-files 'inode/directory;' > "$A/vibeos.Files.desktop"
entry Clocks gnome-clocks > "$A/org.gnome.clocks.desktop"
entry Clock vibeos-clock > "$A/vibeos.Clock.desktop"
entry Weather gnome-weather > "$A/org.gnome.Weather.desktop"
# Weather: GNOME's app without VibeOS's own installed
entry Settings gnome-control-center > "$A/org.gnome.Settings.desktop"
entry Settings vibeos-settings 'x-scheme-handler/foo;' > "$A/vibeos.Settings.desktop"
entry Software gnome-software > "$A/org.gnome.Software.desktop"
entry Software vibeos-software > "$A/vibeos.Software.desktop"
run() { ATOLL_APPS_TABLE=${TBL:-$table} ATOLL_APPS_DIR=$A ATOLL_DATA_DIR=$D sh "$here/../session/atoll-hide-replaced-apps" "$@" 2> "$t/err"; }
# a hidden copy of VibeOS's Browser, as the script wrote it before VibeOS's apps stayed shown
printf '# Written by atoll-session (atoll-hide-replaced-apps), hidden copy of x\n[Desktop Entry]\nNoDisplay=true\n' \
	> "$t/old-hidden"
mkdir -p "$D/applications" && cp "$t/old-hidden" "$D/applications/vibeos.Browser.desktop"
run
check "VibeOS's apps shown: no copy of them, the old hidden one removed (Settings and Software apart)" "[ -z \"\$(find '$D' -name 'vibeos.*' ! -name vibeos.Settings.desktop ! -name vibeos.Software.desktop)\" ]"
H=$D/applications/vibeos.Settings.desktop
check "Settings: VibeOS's app hidden (NoDisplay=true, once, in the entry's group only)" "[ \"\$(grep -c '^NoDisplay=true' '$H')\" = 1 ] && sed -n '/^\\[Desktop Entry\\]/,/^\\[Desktop Action/p' '$H' | grep -qx 'NoDisplay=true' && grep -qx 'Exec=vibeos-settings' '$H'"
check "Software: VibeOS's app hidden, GNOME Software shown" "grep -qx 'NoDisplay=true' '$D/applications/vibeos.Software.desktop' && [ -f '$D/applications/org.gnome.Software.desktop' ] && ! grep -q '^NoDisplay=true' '$D/applications/org.gnome.Software.desktop'"
check "Settings: the original is not touched, GNOME Settings shown" "grep -qx 'NoDisplay=false' '$A/vibeos.Settings.desktop' && [ -f '$D/applications/org.gnome.Settings.desktop' ] && ! grep -q 'NoDisplay=true' '$D/applications/org.gnome.Settings.desktop'"
check "Settings: the hidden copy adds no file type to the cache" "! grep -q 'foo' '$D/applications/mimeinfo.cache'"
check "GNOME Web a plain copy, not hidden" "grep -qx 'NoDisplay=false' '$D/applications/org.gnome.Epiphany.desktop' && ! grep -q '^NoDisplay=true' '$D/applications/org.gnome.Epiphany.desktop'"
check "its action's keys kept" "grep -c '^NoDisplay=false' '$D/applications/org.gnome.Epiphany.desktop' | grep -qx 2"
check "Files: Nautilus shown" "[ -f '$D/applications/org.gnome.Nautilus.desktop' ]"
check "Weather shown" "[ -f '$D/applications/org.gnome.Weather.desktop' ]"
check "Clock: GNOME Clocks shown" "[ -f '$D/applications/org.gnome.clocks.desktop' ]"
check "roles whose GNOME app is not installed make nothing" "[ ! -e '$D/applications/org.gnome.Contacts.desktop' ] && [ ! -e '$D/applications/org.gnome.Calculator.desktop' ]"
check "copies are readable by all" "[ \"\$(stat -c %a '$D/applications/org.gnome.Epiphany.desktop')\" = 644 ]"
c=$D/applications/mimeinfo.cache
check "mimeinfo.cache: GNOME Web and Nautilus, not VibeOS's apps" \
	"grep -qx '\\[MIME Cache\\]' '$c' && grep -qx 'x-scheme-handler/https=org.gnome.Epiphany.desktop;' '$c' && grep -qx 'inode/directory=org.gnome.Nautilus.desktop;' '$c' && ! grep -q vibeos '$c'"
L=$D/xdg/gnome-mimeapps.list
check "gnome-mimeapps.list: Epiphany for html, http, https" \
	"grep -qx 'text/html=org.gnome.Epiphany.desktop;' '$L' && grep -qx 'x-scheme-handler/http=org.gnome.Epiphany.desktop;' '$L' && grep -qx 'x-scheme-handler/https=org.gnome.Epiphany.desktop;' '$L'"
check "gnome-mimeapps.list: Nautilus for folders, and only switched roles" "grep -qx 'inode/directory=org.gnome.Nautilus.desktop;' '$L' && ! grep -qi 'clock\\|text/vcard' '$L'"
check "gnome-mimeapps.list has its group" "grep -qx '\\[Default Applications\\]' '$L'"
check "no .new files left" "[ -z \"\$(find '$D' -name '*.new')\" ]"
before=$(stat -c %i.%Y "$D/applications/org.gnome.Nautilus.desktop")
sleep 1; run
check "unchanged when nothing changed" "[ \"\$(stat -c %i.%Y '$D/applications/org.gnome.Nautilus.desktop')\" = '$before' ]"
sed -i 's/^Name=Web$/Name=Web 2/' "$A/org.gnome.Epiphany.desktop"
run
check "made again when GNOME's file changes" "grep -qx 'Name=Web 2' '$D/applications/org.gnome.Epiphany.desktop'"
entry Contacts gnome-contacts 'text/vcard;' > "$A/org.gnome.Contacts.desktop"
run
check "Contacts switched once installed, its default written" "[ -f '$D/applications/org.gnome.Contacts.desktop' ] && grep -qx 'text/vcard=org.gnome.Contacts.desktop;' '$L'"
entry Messages vibeos-messaging 'x-scheme-handler/sms;x-scheme-handler/smsto;' > "$A/vibeos.Messaging.desktop"
run
check "without Curlew, sms: links have no default of Atoll's" "! grep -q 'scheme-handler/sms' '$L'"
entry Curlew curlew 'x-scheme-handler/sms;x-scheme-handler/smsto;' > "$A/eu.jumplink.curlew.desktop"
run
check "with it, sms: and smsto: are Curlew's" "grep -qx 'x-scheme-handler/sms=eu.jumplink.curlew.desktop;' '$L' && grep -qx 'x-scheme-handler/smsto=eu.jumplink.curlew.desktop;' '$L'"
check "without Hylki, mailto: links and message files have no default of Atoll's" "! grep -q 'mailto\|rfc822' '$L'"
entry Hylki hylki 'x-scheme-handler/mailto;message/rfc822;' > "$A/co.hyprlab.Hylki.desktop"
run
check "with it, both are Hylki's" "grep -qx 'x-scheme-handler/mailto=co.hyprlab.Hylki.desktop;' '$L' && grep -qx 'message/rfc822=co.hyprlab.Hylki.desktop;' '$L'"
check "and VibeOS's Messages, which has the older texts, stays shown" "[ ! -e '$D/applications/vibeos.Messaging.desktop' ]"
rm "$A/org.gnome.Epiphany.desktop"
run
check "GNOME Web's copy and defaults go with it" "[ ! -e '$D/applications/org.gnome.Epiphany.desktop' ] && ! grep -q Epiphany '$L' '$c'"
printf '[Desktop Entry]\nName=Mine\n' > "$D/applications/org.gnome.Calculator.desktop"
entry Calculator gnome-calculator > "$A/org.gnome.Calculator.desktop"
run
check "a file the script did not write is left as it is, and that is said" "grep -qx 'Name=Mine' '$D/applications/org.gnome.Calculator.desktop' && grep -q 'not ours' '$t/err'"
rm "$D/applications/org.gnome.Calculator.desktop"
printf '[Desktop Entry]\nName=Other\n' > "$D/applications/other.desktop"
run --clear
check "--clear removes what the script wrote" "[ ! -e '$D/applications/org.gnome.Nautilus.desktop' ] && [ ! -e '$L' ] && [ ! -e '$c' ]"
check "--clear leaves other files, and the directory with them" "[ -f '$D/applications/other.desktop' ]"
rm "$D/applications/other.desktop"
run
run --clear
check "--clear removes the directories once they are empty" "[ ! -e '$D/applications' ] && [ ! -e '$D/xdg' ]"
TBL=$t/none run
check "no table: nothing made" "[ ! -e '$D/applications' ]"

echo "profile.d:"
av=$here/../session/atoll-data-dirs.sh
vv=$root/session/profile.d/vibeos-data-dirs.sh
# dirs "ENV..." FIRST SECOND VAR: a login shell with ENV, reading FIRST then SECOND
dirs() { e=$1; a=$2; b=$3; v=$4; env -i $e sh -c ". '$a'; . '$b'; . '$a'; printf %s \"\$$v\""; }
def=/usr/local/share/:/usr/share/
for e in DESKTOP_SESSION=atoll XDG_SESSION_DESKTOP=atoll; do
	check "$e, atoll's file first: /usr/share/atoll, then /usr/share/vibeos, once" \
		"[ \"\$(dirs $e '$av' '$vv' XDG_DATA_DIRS)\" = /usr/share/atoll:/usr/share/vibeos:$def ]"
	check "$e, VibeOS's file first: the same" \
		"[ \"\$(dirs $e '$vv' '$av' XDG_DATA_DIRS)\" = /usr/share/atoll:/usr/share/vibeos:$def ]"
done
check "GNOME's list kept behind them" \
	"[ \"\$(dirs 'DESKTOP_SESSION=atoll XDG_DATA_DIRS=/usr/share/gnome:$def' '$av' '$vv' XDG_DATA_DIRS)\" = /usr/share/atoll:/usr/share/vibeos:/usr/share/gnome:$def ]"
check "/usr/share/atoll/xdg first in XDG_CONFIG_DIRS" \
	"[ \"\$(dirs DESKTOP_SESSION=atoll '$av' '$vv' XDG_CONFIG_DIRS)\" = /usr/share/atoll/xdg:/etc/xdg ]"
check "the VibeOS session: no /usr/share/atoll" \
	"[ \"\$(dirs DESKTOP_SESSION=vibeos '$av' '$vv' XDG_DATA_DIRS)\" = /usr/share/vibeos:$def ]"
check "the VibeOS session: XDG_CONFIG_DIRS not set by Atoll" "[ -z \"\$(dirs DESKTOP_SESSION=vibeos '$av' '$vv' XDG_CONFIG_DIRS)\" ]"
check "no session variable (a plain login): nothing" "[ \"\$(dirs 'HOME=/' '$av' '$vv' XDG_DATA_DIRS)\" = /usr/share/vibeos:$def ]"
check "another session named like it: nothing" "[ \"\$(dirs XDG_SESSION_DESKTOP=atoll-x '$av' '$av' XDG_DATA_DIRS)\" = '' ]"

if [ "${1:-}" = --apt ]; then
	echo "apt (Debian sid):"
	# Debian has none of these: with one of them apt stops, and the checks below would see an empty plan
	own='curlew|atoll-compass|vocalis|hylki'
	apps=$(grep -vxE "$own" "$t/apps" | tr '\n' ' ')
	p=$(apt-get -s install --no-install-recommends $apps firefox-esr firefox-esr-mobile-config | sed -n 's/^Inst \([^ ]*\).*/\1/p' | tr '\n' ' ')
	[ -n "$p" ] || [ -n "$(apt-cache policy firefox-esr-mobile-config | sed -n 's/ *Candidate: //p')" ] && ok "apt resolves the apps and Firefox ESR" || fail "apt cannot resolve them"
	apt-get -s install --no-install-recommends $(grep -vxE "$own" "$t/switched") firefox-esr firefox-esr-mobile-config > "$t/plan" &&
		ok "apt resolves them with the companions and viewers" || fail "apt cannot resolve the companions and viewers"
	need=$(sed -n 's/^Inst \([^ ]*\).*/\1/p' "$t/plan" | sort -u)
	hit=$(echo "$need" | grep -xF -f "$t/kit/ourapps-remove" | grep -vxF -f "$t/switched" || true)
	[ -z "$hit" ] && ok "none of the packages apt installs for them is on the image's removal list" || fail "removed by the image, but needed: $hit"
fi
[ $FAILS -eq 0 ] && echo "all ok" || echo "$FAILS failed"
exit $FAILS
