#!/bin/sh
# security-watch.sh: atoll/security-watch/watch on made-up archives and a made-up list of Debian's security tracker (the
# real pins, the real apt), and issue.sh with a stand-in for gh. Needs apt-utils, python3-apt and python3-gi, no network.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
dir=$here/../security-watch
t=$(mktemp -d "${TMPDIR:-/tmp}/security-watch-test.XXXXXX")
trap 'rm -rf "$t"' EXIT
FAILS=0
ok() { echo "  ok: $*"; }
fail() { echo "  FAIL: $*"; FAILS=$((FAILS + 1)); }
is() { if [ "$2" = "$3" ]; then ok "$1: ${3:-nothing}"; else fail "$1: got '$2', want '$3'"; fi; }

# repo NAME ORIGIN PACKAGE=VERSION[=SOURCE]...: a flat repository (Suite unstable, which the pins ask of Debian's)
mkdir "$t/sources"
repo() {
	r=$t/$1; origin=$2; shift 2; mkdir -p "$r"; : > "$r/Packages"
	for p; do
		s=${p#*=}; v=${s%%=*}; s=${s#"$v"}
		printf 'Package: %s\nVersion: %s\n%sArchitecture: arm64\nMaintainer: t <t@example.org>\nFilename: ./%s.deb\nSize: 1\nSHA256: %064d\nDescription: t\n\n' \
			"${p%%=*}" "$v" "${s:+Source: ${s#=}
}" "${p%%=*}" 0 >> "$r/Packages"
	done
	(cd "$r" && rm -f Release && apt-ftparchive -o APT::FTPArchive::Release::Origin="$origin" -o APT::FTPArchive::Release::Suite=unstable release . > "$t/Release" && mv "$t/Release" .)
	printf 'Types: deb\nURIs: file:%s\nSuites: ./\nTrusted: yes\n' "$r" > "$t/sources/$(basename "$r").sources"
}
debian() {
	repo debian Debian modemmanager=1.24.2-3 libmm-glib0=1.24.2-3=modemmanager network-manager=1.58.1-1 \
		libcamera0.9=0.9.0-1=libcamera libmutter-51-0=51.0-4=mutter gnome-shell=51.0-4 libwebkitgtk-6.0-4=2.54.5-1=webkit2gtk \
		gnome-calls=51.1-1 "$@"
}
debian
repo atoll Atoll modemmanager=1.24.2-2+atoll1 libmm-glib0=1.24.2-2+atoll1=modemmanager network-manager=1.58.1-1+fajita1 \
	libcamera0.8=0.8.0-4+atoll1=libcamera gnome-calls=51.1-1+atoll3 atoll-session=0.1 atoll-mobile-shell=51.2.mobile.8-0+atoll15
repo vibeos VibeOS libfprint-2-2=1:1.94.100-1+surya2=libfprint libwebkitgtk-6.0-4=2.54.3-1+neo6=webkit2gtk

# tracker LINE...: the list; the holes it numbers are CVE-1, CVE-2, ...
tracker() {
	{ printf 'VERSION 1\n'; for i in 1 2 3 4 5; do echo "CVE-$i,,a hole, with a comma"; done; echo; printf '%s\n' "$@"; printf '\nx,x\n'; } |
		python3 -c 'import sys, zlib; sys.stdout.buffer.write(zlib.compress(sys.stdin.buffer.read()))' > "$t/tracker"
}
# watch: the report, "SOURCE HOLES;" for each row; what it says on stderr in $t/log
watch() {
	python3 -I "$dir/watch" --sources "$t/sources" --tracker "file://$t/tracker" --behind "$t/behind" > "$t/report" 2> "$t/log" || { echo "exit $?"; return; }
	awk -F' [|] ' '/^\| / && !/^\| (Source|---)/ { sub(/^\| /, "", $1); gsub(/\[|\]\([^)]*\)/, "", $4); printf "%s: %s; ", $1, $4 }' "$t/report"
}

echo "watch"
tracker 'modemmanager,0,S  F,1.24.2-3,' 'modemmanager,1,S  F,1.20.0-1,' 'modemmanager,2,S   ,,'
is "a hole sid closed after the build's version; one closed before it and an open one do not count" "$(watch)" "modemmanager: CVE-1 (1.24.2-3); "
grep -q '| 1.24.2-2+atoll1 (Atoll) | 1.24.2-3 |.*| libmm-glib0 modemmanager |$' "$t/report" && ok "the row names the build, sid and the packages" ||
	fail "the row: $(grep modemmanager "$t/report")"
tracker 'modemmanager,0,S  F,1.24.2-4,'
is "closed in a version sid does not have yet" "$(watch)" ""
[ ! -s "$t/report" ] && ok "nothing to say: an empty report" || fail "the report: $(cat "$t/report")"
grep -q '^modemmanager: 1.24.2-2+atoll1 (Atoll), sid 1.24.2-3: nothing missing' "$t/log" && ok "the log has what was compared" || fail "the log: $(cat "$t/log")"
tracker 'modemmanager,0,S  F,1.24.2-3,1.24.2-2+atoll1'
is "the tracker says the build does not have the hole" "$(watch)" ""
tracker 'modemmanager,0,B  F,1.24.2-3,' 'x,1,S  F,1.0,'
is "a line about a binary package" "$(watch)" ""
tracker 'libcamera,3,S  F,0.9.0-1,'
is "a library that has another name in sid by now" "$(watch)" "libcamera: CVE-4 (0.9.0-1); "
tracker 'webkit2gtk,0,S  F,2.54.4-1,' 'gnome-calls,1,S  F,51.1-1,'
is "VibeOS's build the pins keep away; a hole closed in the version the build is made from" "$(watch)" ""
tracker 'mutter,0,S  F,51.0-4,' 'gnome-shell,1,S  F,51.0-4,'
is "the mobile shell's copies, newer than the fix" "$(watch)" ""
debian libmutter-52-0=52.0-1=mutter libfprint-2-2=1:1.94.10-2=libfprint
tracker 'mutter,0,S  F,51.3-1,' 'libfprint,1,S  F,1:1.94.10-2,'
is "the mobile shell's mutter, older than the fix; VibeOS's build with the higher number" "$(watch)" "mutter: CVE-1 (51.3-1); "

# GTK has no pin: Atoll's build comes over Debian's same version, and any newer one of Debian's replaces it
# behind: the second report, "SOURCE BUILD SID PACKAGES;" for each row
behind() { awk -F' [|] ' '/^\| / && !/^\| (Source|---)/ { sub(/^\| /, "", $1); sub(/ \|$/, "", $4); printf "%s %s %s %s; ", $1, $2, $3, $4 }' "$t/behind"; }
GTK="libgtk-4-1=4.24.1+ds-1+atoll1=gtk4 libgtk-4-common=4.24.1+ds-1+atoll1=gtk4"
repo gtk Atoll $GTK
debian libgtk-4-1=4.24.1+ds-1=gtk4 libgtk-4-common=4.24.1+ds-1=gtk4
tracker 'x,1,S  F,1.0,'
is "GTK: Atoll's build over Debian's same version" "$(watch)$(behind)" ""
[ ! -s "$t/behind" ] && ok "nothing replaced: an empty report" || fail "the second report: $(cat "$t/behind")"
debian libgtk-4-1=4.24.1+ds-1+b1=gtk4 libgtk-4-common=4.24.1+ds-1=gtk4
is "GTK: a rebuild of Debian's" "$(watch)$(behind)" "gtk4 4.24.1+ds-1+atoll1 4.24.1+ds-1+b1 libgtk-4-1; "
debian libgtk-4-1=4.24.2+ds-1=gtk4 libgtk-4-common=4.24.2+ds-1=gtk4
tracker 'gtk4,0,S  F,4.24.2+ds-1,'
is "GTK: a newer version of Debian's, with a security fix a phone then has" "$(watch)$(behind)" \
	"gtk4 4.24.1+ds-1+atoll1 4.24.2+ds-1 libgtk-4-1 libgtk-4-common; "
repo gtk Atoll $GTK modemmanager-dev=1.24.2-2+atoll1=modemmanager
debian modemmanager-dev=1.24.2-3=modemmanager
is "a package the pin of its source does not name" "$(watch)$(behind)" ""
rm -r "$t/gtk" "$t/sources/gtk.sources"
debian
printf 'not a list' > "$t/tracker"
is "no list from the tracker" "$(watch)" "exit 1"
tracker 'mutter,0,S  F,51.3-1,'
printf 'Types: deb\nURIs: file:%s/gone\nSuites: ./\nTrusted: yes\n' "$t" > "$t/sources/gone.sources"
is "one archive more, which cannot be read" "$(watch)" "exit 1"
rm "$t/sources/gone.sources"
repo atoll Atoll
is "an archive without packages" "$(watch)" "exit 1"

echo "issue.sh"
mkdir "$t/bin"
cat > "$t/bin/gh" <<'S'
#!/bin/sh
case "$1 $2" in
"issue list") cat "$GH_T/open" ;;
"issue view") cat "$GH_T/body" ;;
*) echo "$2 $3" >> "$GH_T/calls" ;;
esac
S
chmod 755 "$t/bin/gh"
# issue OPEN BODY REPORT: which writing commands of gh it calls
issue() {
	printf '%s' "$1" > "$t/open"; printf '%s\n' "$2" > "$t/body"; printf '%s' "$3" > "$t/r"; : > "$t/calls"
	GH_T=$t PATH="$t/bin:$PATH" sh "$dir/issue.sh" "$t/r" > /dev/null || echo "exit $?"
	tr '\n' ';' < "$t/calls"
}
is "nothing missing, none open" "$(issue "" "" "")" ""
is "something missing, none open" "$(issue "" "" "a list")" "create --title;"
is "the same as before" "$(issue 7 "a list" "a list")" ""
is "another list" "$(issue 7 "a list" "a longer list")" "edit 7;comment 7;"
is "nothing missing any more" "$(issue 7 "a list" "")" "close 7;"
is "no report" "$(PATH="$t/bin:$PATH" GH_T=$t sh "$dir/issue.sh" "$t/none" 2> /dev/null || echo "exit $?"; cat "$t/calls")" "exit 1
close 7"
is "another title" "$(printf 'a list' > "$t/r"; : > "$t/open"; : > "$t/calls"; GH_T=$t PATH="$t/bin:$PATH" sh "$dir/issue.sh" "$t/r" "A title" > /dev/null; tr '\n' ';' < "$t/calls")" "create --title;"

[ $FAILS = 0 ] || { echo "$FAILS failed"; exit 1; }
echo "all passed"
