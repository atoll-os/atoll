#!/bin/sh
# debian-out.sh (Debian, for apt and dpkg-query): image/debian-out.sh takes gnome-sushi and LibreOffice out of a made-up
# base image, and with them what only they need; all else stays and stays wanted. apt's own resolver works on a made-up
# package state (status and extended_states), nothing is installed or removed here. check-image.sh fails an image that
# has one of the packages, and nautilus' build only suggests gnome-sushi. No root, no network.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
img=$here/../image
FAILS=0
ok() { echo "  ok: $*"; }
fail() { echo "  FAIL: $*"; FAILS=$((FAILS + 1)); }
t=$(mktemp -d)
trap 'rm -rf "$t"' EXIT
export T="$t"
D=$t/m/var/lib/dpkg

cat > "$t/opts" <<EOF
Dir::State "$t/state"; Dir::State::status "$D/status"; Dir::State::extended_states "$t/ext"; Dir::Cache "$t/cache";
Dir::Etc "$t/etc"; APT::Architecture "arm64"; APT::Architectures "arm64"; Debug::NoLocking "1";
EOF
# apt-get: always apt's plan; without -s the planned packages leave the made-up state
cat > "$t/apt" <<'STUB'
#!/bin/sh
export APT_CONFIG="$T/opts"
apt-get -s "$@" > "$T/plan" || exit 1
cat "$T/plan"
for a; do [ "$a" != -s ] || exit 0; done
sed -n 's/^Remv \([^ :]*\).*/\1/p' "$T/plan" > "$T/gone"
awk -v gone="$(tr '\n' ' ' < "$T/gone")" 'BEGIN { n = split(gone, a, " "); for (i = 1; i <= n; i++) g[a[i]] = 1; RS = ""; ORS = "\n\n" } !($2 in g)' \
	"$T/m/var/lib/dpkg/status" > "$T/new"
mv "$T/new" "$T/m/var/lib/dpkg/status"
STUB
printf '#!/bin/sh\nAPT_CONFIG="$T/opts" exec apt-mark "$@"\n' > "$t/mark"
printf '#!/bin/sh\nexec dpkg-query --admindir="$T/m/var/lib/dpkg" "$@"\n' > "$t/query"
chmod +x "$t/apt" "$t/mark" "$t/query"
export APT="$t/apt" APTMARK="$t/mark" QUERY="$t/query"

pkg() { # auto|manual NAME [FIELD: VALUE]...
	[ "$1" = manual ] || printf 'Package: %s\nArchitecture: arm64\nAuto-Installed: 1\n\n' "$2" >> "$t/ext"
	printf 'Package: %s\nStatus: install ok installed\nMaintainer: x <x@example.org>\nArchitecture: arm64\nVersion: 51-1\n' "$2" >> "$D/status"
	shift 2
	[ $# = 0 ] || printf '%s\n' "$@" >> "$D/status"
	printf 'Description: x\n\n' >> "$D/status"
}
clean() {
	rm -rf "$t/m" "$t/state" "$t/cache" "$t/etc" "$t/ext"
	mkdir -p "$D/info" "$D/updates" "$t/state/lists/partial" "$t/cache/archives/partial" "$t/etc/apt.conf.d" "$t/etc/preferences.d" "$t/etc/sources.list.d"
	: > "$D/status"; : > "$t/ext"; : > "$t/etc/sources.list"
}
apps() {
	pkg auto nautilus 'Recommends: gnome-sushi, librsvg2-common'
	pkg auto librsvg2-common; pkg auto papers; pkg auto loupe
}
office() {
	pkg auto gnome-sushi 'Depends: nautilus, gir1.2-lokdocview-0.1, gir1.2-soup-3.0'
	pkg auto gir1.2-soup-3.0
	pkg auto gir1.2-lokdocview-0.1 'Depends: liblibreofficekitgtk (= 51-1)'
	pkg auto liblibreofficekitgtk 'Depends: libreoffice-core'
	pkg auto libreoffice-core 'Depends: libreoffice-common, liborcus' 'Recommends: libreoffice-gtk3'
	pkg auto libreoffice-common; pkg auto liborcus; pkg auto libreoffice-gtk3 'Depends: libreoffice-core'
}
core() { pkg manual gnome-core 'Depends: nautilus (>= 51), gnome-sushi (>= 50), papers | evince' 'Recommends: loupe'; }
have() { "$QUERY" -W -f '${Package} '; }
run() { sh "$img/debian-out.sh" "$t/m" > "$t/out" 2>&1; }

echo "gnome-sushi and LibreOffice out of the base:"
clean; core; apps; office; pkg auto orphan
run && [ "$(have)" = "librsvg2-common loupe nautilus orphan papers " ] && ok "they go with what only they need, the others stay" ||
	fail "left: $(have) $(cat "$t/out")"
a=$("$APT" -s autoremove | sed -n 's/^Remv //p')
[ -z "$a" ] && ok "a later autoremove takes nothing" || fail "a later autoremove takes: $a"
run && [ "$(have)" = "librsvg2-common loupe nautilus orphan papers " ] && ok "a base without them is left as it is" || fail "a second run: $(cat "$t/out")"
clean; apps; pkg manual gnome-screenshot
run && [ "$(have)" = "librsvg2-common loupe nautilus papers " ] && ok "gnome-screenshot goes, too" || fail "with gnome-screenshot: $(have) $(cat "$t/out")"
clean; core; apps; office; pkg manual tool 'Depends: gnome-sushi'
n=$(have)
if run; then fail "a package that needs gnome-sushi passes"
elif [ "$(have)" = "$n" ]; then ok "a package that needs gnome-sushi stops the build, nothing is gone"
else fail "stopped after the removal"; fi
clean; core; apps; office; pkg manual tool 'Depends: libreoffice-core'
run && fail "LibreOffice stays and the build goes on" || ok "a package that keeps LibreOffice stops the build"
clean; apps; pkg manual libreoffice-core
run && fail "LibreOffice without gnome-sushi passes" || ok "so does LibreOffice without gnome-sushi"
a=$(grep -n '^sh "$here/debian-out.sh" "$M"$' "$img/system.sh" | cut -d: -f1)
b=$(grep -n '"$repo/image/build-system.sh"' "$img/system.sh" | cut -d: -f1)
[ -n "$a" ] && [ "$a" -lt "$b" ] && ok "system.sh runs it before build-system.sh" || fail "system.sh does not run it before build-system.sh"

echo "check-image.sh:"
check() { sh "$img/check-image.sh" "$t/m" 2>/dev/null || true; }
clean; pkg auto nautilus; check > "$t/out"
! grep -E 'FAIL.*(sushi|ibre[oO]ffice|lokdoc)' "$t/out" && grep -q 'ok: nothing of LibreOffice' "$t/out" && ok "an image without them passes" || fail "an image without them"
for p in gnome-sushi gnome-screenshot libreoffice-core libreoffice-writer; do
	clean; pkg auto $p; check > "$t/out"
	grep -q "FAIL: .*$p" "$t/out" && ok "an image with $p fails" || fail "an image with $p passes"
done
clean; pkg auto libwebkitgtk-6.0-4; check > "$t/out"
grep -q 'FAIL: gir1.2-webkit-6.0 is not installed' "$t/out" && grep -q 'FAIL: gir1.2-javascriptcoregtk-6.0 is not installed' "$t/out" &&
	ok "an image without the typelibs for signing in to a Wi-Fi fails" || fail "an image without WebKit's typelibs passes"

echo "Files:"
# the line of files/build.sh on Debian's control file; build.sh looks at the finished package too
printf 'Package: nautilus\nDepends:\n x,\nRecommends:\n gnome-sushi,\n librsvg2-common,\nBreaks:\n y,\n' > "$t/control"
s=$(sed -n "s/^sed -i '\(.*gnome-sushi.*\)' debian\/control\$/\1/p" "$here/../files/build.sh")
[ -n "$s" ] && [ "$(sed "$s" "$t/control" | tr -d '\n')" = "Package: nautilusDepends: x,Suggests: gnome-sushi,Recommends: librsvg2-common,Breaks: y," ] &&
	ok "gnome-sushi goes from Recommends to Suggests" || fail "build.sh makes of it: $(sed "$s" "$t/control")"
[ $FAILS -eq 0 ] && echo "all ok" || echo "$FAILS failed"
exit $FAILS
