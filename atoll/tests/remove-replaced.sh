#!/bin/sh
# remove-replaced.sh: image/remove-replaced.sh takes the packages of image/replaced.atoll out of a made-up image, only
# when each one's replacement is there and apt removes nothing else; system.sh and check-image.sh use the list.
# apt-get and dpkg-query are stand-ins; no root, no network.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
img=$here/../image
FAILS=0
ok() { echo "  ok: $*"; }
fail() { echo "  FAIL: $*"; FAILS=$((FAILS + 1)); }
t=$(mktemp -d)
trap 'rm -rf "$t"' EXIT
L=$(sed 's/#.*//' "$img/replaced.atoll" | sed '/^$/d')
# -s prints the plan (with what $T/extra names, as if apt wanted that too); without it the packages go
cat > "$t/apt" <<'STUB'
#!/bin/sh
sim=0; pk=
for a; do case $a in -s) sim=1 ;; -*|remove) ;; *) pk="$pk $a" ;; esac; done
for p in $pk; do
	if [ $sim = 1 ]; then echo "Remv $p [1:0.1.8]"; else rm "$T/st/$p"; fi
done
[ $sim = 0 ] || [ ! -f "$T/extra" ] || echo "Remv $(cat "$T/extra") [1:0.1.8]"
STUB
cat > "$t/status" <<'STUB'
#!/bin/sh
[ -e "$T/st/$1" ] && printf 'ii '
STUB
chmod +x "$t/apt" "$t/status"
export T="$t" APT="$t/apt" STATUS="$t/status"
j=$t/m/etc/xdg/vibeos-launcher/layout.json
fresh() {
	rm -rf "$t/st" "$t/m" "$t/extra"; mkdir -p "$t/st" "$t/m/usr/share/applications" "${j%/*}"
	for p in $L vibeos-calendar vibeos-settings; do : > "$t/st/$p"; done
	for d in $(sed 's/#.*//' "$here/../session/apps" | awk '$2 == "switch" || $2 == "viewer" { print $4 }'); do : > "$t/m/usr/share/applications/$d"; done
	# as build-system.sh installs it
	sed 's/"org.gnome.Showtime.desktop"/"vibeos.Video.desktop"/' "$here/../../image/kit/home-layout.json" > "$j"
}
run() { sh "$img/remove-replaced.sh" "$t/m" > "$t/out" 2>&1; }

fresh
run && [ "$(ls "$t/st" | tr '\n' ' ')" = "vibeos-calendar vibeos-settings " ] && ok "they go, Calendar and Settings stay" ||
	fail "left: $(ls "$t/st" | tr '\n' ' ') $(cat "$t/out")"
bad=; for p in $L; do ! grep -qi "\"vibeos\.${p#vibeos-}\.desktop\"" "$j" || bad="$bad $p"; done
[ -z "$bad" ] && ok "the home screen of VibeOS's session names none of them" || fail "the home screen names$bad"
grep -q '"org.gnome.Showtime.desktop"' "$j" && grep -q '"org.gnome.Calls.desktop"' "$j" && grep -q '"vibeos.Calendar.desktop"' "$j" &&
	ok "it names the apps that have the places" || fail "the home screen: $(tr -d '\n ' < "$j")"
fresh; echo vibeos-speech-common > "$t/extra"
if run; then fail "a further package in apt's plan passes"
elif [ -e "$t/st/vibeos-dialer" ]; then ok "a further package in apt's plan stops the build, nothing is gone"
else fail "stopped after the removal"; fi
fresh; rm "$t/st/vibeos-weather"
run && fail "a missing one passes" || ok "one that is not installed stops the build"
fresh; rm "$t/m/usr/share/applications/org.gnome.Calls.desktop"
if run; then fail "a missing replacement passes"
elif [ -e "$t/st/vibeos-dialer" ]; then ok "without Calls the dialer stays and the build stops"
else fail "stopped after the removal"; fi

for p in $L; do
	grep -qE "(^|[ ,|])$p([ ,(]|\$)" "$here/../debian/control" && fail "debian/control names $p" || ok "no package of Atoll's names $p"
	! grep -qx "$p" "$img/left-out.atoll" || fail "$p is in left-out.atoll too: it would not be there to remove"
done
grep -q '^sh "$here/remove-replaced.sh" "$M"$' "$img/system.sh" && ok "system.sh runs it" || fail "system.sh does not run it"
grep -q '"$here/replaced.atoll"' "$img/check-image.sh" && ok "check-image.sh reads the list" || fail "check-image.sh does not read the list"
[ $FAILS -eq 0 ] && echo "all ok" || echo "$FAILS failed"
exit $FAILS
