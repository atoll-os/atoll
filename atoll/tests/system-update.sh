#!/bin/sh
# system-update.sh [--deb PKG.deb] [HELPER DIR]: atoll-system-update's logic, with no root and no real apt: the helper
# runs on stand-ins for apt-get, apt-cache and apt-config (a made-up archive and a canned dry run) and on a made-up
# dpkg database that the real dpkg-query reads (dpkg --compare-versions is the real one too).
#
#   HELPER, DIR   the helper and the directory with the polkit policy (password/ next to tests/ by default)
#   --deb PKG.deb the same on the files as the .deb installs them (unpacked with ar and tar)
#
# What it checks:
#   - the plan: the set is what an origin has newer than the installed version, each at its exact version; Atoll's
#     origin wins over VibeOS's, the configured order decides, a component filter keeps VibeOS's main out; a held
#     package is listed and stays out; plan --json is valid and says the same
#   - the removal guard: a removal is refused unless a package of the transaction Replaces it and Conflicts with or
#     Breaks it; a held package the dry run would change, a package that does not reach its version, and apt finding
#     no solution are refused
#   - the battery (at least 30 % or a charger, a peripheral's battery not counted) and the free space
#   - the restart rule against two dpkg states
#   - the test hooks are inert without ATOLL_SU_TEST=1; start refuses a caller that is not root
#   - the polkit policy: the action, auth_admin_keep for the active session, the path the package installs
set -eu
here=$(cd "$(dirname "$0")" && pwd)
deb=
case ${1:-} in
--deb) deb=$2; shift 2 ;;
esac
FAILS=0
ok() { echo "  ok: $*"; }
fail() { echo "  FAIL: $*"; FAILS=$((FAILS + 1)); }
for c in dpkg dpkg-query awk; do
	command -v "$c" > /dev/null || { echo "SKIP: no $c"; exit 77; }
done

t=$(mktemp -d)
trap 'rm -rf "${t:?}"' EXIT

if [ -n "$deb" ]; then
	mkdir "$t/root"
	m=$(ar t "$deb" | grep '^data\.tar')
	case $m in
	*.xz) ar p "$deb" "$m" | tar -xJ -C "$t/root" ;;
	*.zst) ar p "$deb" "$m" | zstd -dc | tar -x -C "$t/root" ;;
	*.gz) ar p "$deb" "$m" | tar -xz -C "$t/root" ;;
	*) ar p "$deb" "$m" | tar -x -C "$t/root" ;;
	esac
	helper=$t/root/usr/libexec/atoll-system-update
	policy=$t/root/usr/share/polkit-1/actions/org.atoll.system-update.policy
else
	helper=${1:-$here/../password/atoll-system-update}
	policy=${2:-$here/../password}/org.atoll.system-update.policy
fi
helper=$(readlink -f "$helper")

echo "the files:"
[ -x "$helper" ] && ok "atoll-system-update is executable" || fail "$helper is missing or not executable"
[ -s "$policy" ] && ok "the policy is there" || fail "$policy is missing"
want=/usr/libexec/atoll-system-update
grep -q "<annotate key=\"org.freedesktop.policykit.exec.path\">$want</annotate>" "$policy" &&
	ok "the policy's exec.path is $want" || fail "the policy's exec.path is not $want"
grep -q '<action id="org.atoll.system-update">' "$policy" && ok "the policy's action is org.atoll.system-update" ||
	fail "the policy's action id"
grep -q '<allow_active>auth_admin_keep</allow_active>' "$policy" && grep -q '<allow_any>no</allow_any>' "$policy" &&
	grep -q '<allow_inactive>no</allow_inactive>' "$policy" && ok "auth_admin_keep for the active session only" ||
	fail "the policy's defaults"
if [ -z "$deb" ]; then
	grep -q '^password/atoll-system-update usr/libexec$' "$here/../debian/atoll-password.install" &&
		grep -q '^password/org.atoll.system-update.policy usr/share/polkit-1/actions$' \
			"$here/../debian/atoll-password.install" &&
		ok "debian/atoll-password.install installs the helper and the policy" || fail "debian/atoll-password.install"
fi
if command -v xmllint > /dev/null; then
	xmllint --noout "$policy" 2> /dev/null && ok "the policy is well-formed XML" || fail "the policy is not well-formed"
fi
sh -n "$helper" && ok "sh -n" || fail "sh -n"

# ---- the made-up world ----------------------------------------------------------------------------------------------
F=$t/fake
mkdir -p "$F/bin" "$F/idx" "$F/show" "$F/dpkg/updates" "$F/dpkg/info"
cat > "$F/bin/apt-get" <<'EOF'
#!/bin/sh
case " $* " in
*" indextargets "*)
	o= c=
	for a; do
		case $a in "Origin: "*) o=${a#Origin: } ;; "Component: "*) c=${a#Component: } ;; esac
	done
	for f in "$FAKE/idx/${o}_"*.Packages; do
		[ -f "$f" ] || continue
		if [ -n "$c" ]; then case $f in *_"$c".Packages) ;; *) continue ;; esac; fi
		echo "$f"
	done ;;
*" -s "*) cat "$FAKE/sim"; exit "$(cat "$FAKE/sim.rc")" ;;
esac
exit 0
EOF
cat > "$F/bin/apt-cache" <<'EOF'
#!/bin/sh
[ "$1" = show ] && [ -f "$FAKE/show/${2%%=*}" ] && cat "$FAKE/show/${2%%=*}"
exit 0
EOF
cat > "$F/bin/apt-config" <<'EOF'
#!/bin/sh
echo "$2='arm64'"
EOF
chmod 755 "$F/bin/"*

# idx ORIGIN COMPONENT NAME VERSION [ARCH]: a stanza in that origin's component index
idx() {
	printf 'Package: %s\nVersion: %s\nArchitecture: %s\n\n' "$3" "$4" "${5:-arm64}" >> "$F/idx/$1_$2.Packages"
}
# st NAME VERSION [STATUS]: a stanza of the dpkg database ("hold" for a held package)
st() {
	printf 'Package: %s\nStatus: %s ok installed\nPriority: optional\nArchitecture: all\nVersion: %s\n' "$1" "${3:-install}" "$2"
	printf 'Maintainer: t <t@example.org>\nDescription: %s\n\n' "$1"
}
mkstatus() { # DIR: the phone
	mkdir -p "$1/updates" "$1/info"
	{ st atoll-session 0.1.15; st libfoo 1.0; st heldpkg 1.0 hold; st atoll-device-x 1.0; st vibeos-app 1.0
	  st vibeos-only 1.0; st mainonly 1.0; st untouched 1.0; st libc6 2.0; st linux-image-x 5.0; } > "$1/status"
}
mkstatus "$F/dpkg"
# Atoll's archive
idx Atoll main atoll-session 0.1.16
idx Atoll main libfoo 1.1
idx Atoll main heldpkg 1.1
idx Atoll main atoll-device-x 1.1
idx Atoll main vibeos-app 1.2
idx Atoll main untouched 1.0
idx Atoll main wrongarch 9.0 amd64
# VibeOS's: the system component, and main, which is not asked for
idx VibeOS system vibeos-app 1.5
idx VibeOS system vibeos-only 1.1
idx VibeOS system vibeos-only 1.0.5
idx VibeOS main mainonly 2.0

# run_helper ARGS...: the helper on the stand-ins
run_helper() {
	env ATOLL_SU_TEST=1 FAKE="$F" PATH="$F/bin:$PATH" ATOLL_SU_ADMINDIR="$F/dpkg" ATOLL_SU_CONF="$t/none" \
		ATOLL_SU_APT_HELPER="$t/none" ATOLL_SU_RUN="$t/run" ATOLL_SU_LIB="$t/lib" ATOLL_SU_TMP="$t" \
		ATOLL_SU_POWER="$t/power" "$helper" "$@"
}
inst_lines() { # the dry run: what apt would install, from the plan below
	cat <<'EOF'
Inst atoll-session [0.1.15] (0.1.16 Atoll:atoll [all])
Inst libfoo [1.0] (1.1 Atoll:atoll [all])
Inst atoll-device-x [1.0] (1.1 Atoll:atoll [all])
Inst vibeos-app [1.0] (1.2 Atoll:atoll [all])
Inst vibeos-only [1.0] (1.1 VibeOS:forky [all])
Inst newdep (1.0 Debian:sid [all])
EOF
}
sim() { # RC, then the extra lines on stdin
	{ inst_lines; cat; } > "$F/sim"
	echo "$1" > "$F/sim.rc"
}
want() { # NAME, the plan's text on stdin: the line must be there
	grep -qxF "$1" "$t/plan.txt" && ok "$2" || fail "$2 (no line: $1)"
}

echo "the plan:"
sim 0 < /dev/null
run_helper plan > "$t/plan.txt"
want "set atoll-session 0.1.15 0.1.16 Atoll" "a newer Atoll package is in the set"
want "set libfoo 1.0 1.1 Atoll" "libfoo at its exact version"
want "set vibeos-app 1.0 1.2 Atoll" "Atoll's version wins over VibeOS's 1.5 (the first origin)"
want "set vibeos-only 1.0 1.1 VibeOS" "a package only VibeOS's system component has: the newest of its versions"
want "held heldpkg 1.0 1.1 Atoll" "a held package is listed and stays out of the set"
grep -q '^set heldpkg' "$t/plan.txt" && fail "the held package is in the set" || ok "the held package is not in the set"
grep -q 'mainonly' "$t/plan.txt" && fail "VibeOS's main component is read" || ok "VibeOS's main component is left out (Component: system)"
grep -q '^set untouched\|^set wrongarch\|^set .* libc6' "$t/plan.txt" &&
	fail "a package that is not newer, or of another architecture, is in the set" ||
	ok "an equal version and another architecture are not in the set"
grep -qxF "inst newdep - 1.0" "$t/plan.txt" && ok "a dependency apt brings is listed" || fail "the dependency is not listed"
grep -q '^refuse' "$t/plan.txt" && fail "a clean plan refuses: $(grep '^refuse' "$t/plan.txt")" || ok "a clean plan refuses nothing"
grep -qxF "rc 0" "$t/plan.txt" && ok "the dry run's status is kept" || fail "no rc line"

echo "the plan as JSON:"
run_helper plan --json > "$t/plan.json"
if command -v python3 > /dev/null; then
	python3 -I - "$t/plan.json" <<'EOF' && ok "valid JSON, the set, the held list and no refusal" || fail "the JSON"
import json, sys
p = json.load(open(sys.argv[1]))
s = {x["name"]: x for x in p["set"]}
assert s["vibeos-app"]["new"] == "1.2" and s["vibeos-app"]["origin"] == "Atoll", s
assert s["atoll-device-x"]["step"] == "device" and s["libfoo"]["step"] == "system", s
assert [x["name"] for x in p["held"]] == ["heldpkg"], p["held"]
assert p["refuse"] is None and p["rc"] == 0 and p["remove"] == [], p
EOF
else
	grep -q '"refuse":null' "$t/plan.json" && grep -q '"name":"vibeos-app","old":"1.0","new":"1.2","origin":"Atoll"' \
		"$t/plan.json" && ok "the JSON has the set and no refusal" || fail "the JSON"
fi

echo "the order of the origins:"
printf '# VibeOS first\nVibeOS:system\nAtoll\n' > "$t/order"
ATOLL_SU_CONF=$t/order run_helper plan > "$t/plan.txt" 2>&1 || true
# run_helper sets ATOLL_SU_CONF itself, so write the file where it looks
printf '# VibeOS first\nVibeOS:system\nAtoll\n' > "$t/none"
run_helper plan > "$t/plan.txt"
want "set vibeos-app 1.0 1.5 VibeOS" "a configured order puts VibeOS's 1.5 first"
rm -f "$t/none"

echo "the removal guard:"
printf 'Package: libfoo\nVersion: 1.1\nReplaces: other, oldicons (<< 2)\nConflicts: oldicons\n\n' > "$F/show/libfoo"
sim 0 <<'EOF'
Remv oldicons [1.0]
EOF
run_helper plan > "$t/plan.txt"
want "remv oldicons 1.0 libfoo" "Replaces + Conflicts (the name second in each field): allowed, by libfoo"
grep -q '^refuse' "$t/plan.txt" && fail "an allowed removal refuses" || ok "the allowed removal refuses nothing"
printf 'Package: libfoo\nVersion: 1.1\nReplaces: oldicons\nBreaks: x, oldicons (<< 2)\n\n' > "$F/show/libfoo"
run_helper plan > "$t/plan.txt"
want "remv oldicons 1.0 libfoo" "Replaces + Breaks: allowed"
printf 'Package: libfoo\nVersion: 1.1\nReplaces: oldicons\n\n' > "$F/show/libfoo"
run_helper plan > "$t/plan.txt"
want "remv oldicons 1.0 -" "Replaces alone: nobody replaces it"
want "refuse removal oldicons" "Replaces alone: refused"
printf 'Package: libfoo\nVersion: 1.1\nConflicts: oldicons\n\n' > "$F/show/libfoo"
run_helper plan > "$t/plan.txt"
want "refuse removal oldicons" "Conflicts alone: refused"
rm -f "$F/show/libfoo"
run_helper plan > "$t/plan.txt"
want "refuse removal oldicons" "no package fields at all: refused"
run_helper plan --json > "$t/plan.json"
grep -q '"refuse":{"reason":"removal","names":"oldicons"}' "$t/plan.json" &&
	grep -q '"remove":\[{"name":"oldicons","old":"1.0","by":"-"}\]' "$t/plan.json" &&
	ok "the JSON carries the refused removal" || fail "the JSON of the refused removal: $(cat "$t/plan.json")"

echo "the other refusals:"
sim 0 <<'EOF'
Inst heldpkg [1.0] (1.1 Atoll:atoll [all])
EOF
run_helper plan > "$t/plan.txt"
want "refuse held heldpkg" "a held package the dry run would change: refused"
sim 100 <<'EOF'
E: Unable to correct problems, you have held broken packages.
EOF
run_helper plan > "$t/plan.txt"
grep -q '^refuse resolve E: Unable to correct problems' "$t/plan.txt" && ok "apt finding no solution: refused (resolve)" ||
	fail "no resolve refusal: $(grep refuse "$t/plan.txt")"
sed -i '/^Inst libfoo /d' "$F/sim"
echo 0 > "$F/sim.rc"
run_helper plan > "$t/plan.txt"
want "refuse missing libfoo" "a package of the set that would not reach its version: refused (missing)"
inst_lines | sed 's/^Inst libfoo \[1.0\] (1.1/Inst libfoo [1.0] (1.0.9/' > "$F/sim"
run_helper plan > "$t/plan.txt"
want "refuse missing libfoo" "a package that reaches another version: refused (missing)"
sim 0 < /dev/null

echo "the battery:"
power() { # NAME KEY=VALUE...: a supply in the fake sysfs
	n=$1; shift
	mkdir -p "$t/power/$n"
	for kv; do printf '%s\n' "${kv#*=}" > "$t/power/$n/${kv%%=*}"; done
}
check_power() { # EXPECTED NAME
	got=0
	run_helper check-power || got=$?
	[ "$got" = "$1" ] && ok "$2" || fail "$2 (exit $got, expected $1)"
}
rm -rf "$t/power"; mkdir "$t/power"
check_power 0 "no battery (a desk): allowed"
power BAT0 type=Battery capacity=29 status=Discharging
check_power 1 "29 % on the battery: refused"
power BAT0 type=Battery capacity=30 status=Discharging
check_power 0 "30 %: allowed"
power BAT0 type=Battery capacity=5 status=Charging
check_power 0 "5 % and charging: allowed"
power BAT0 type=Battery capacity=5 status=Discharging
power AC type=Mains online=1
check_power 0 "5 % with a charger online: allowed"
power AC type=Mains online=0
check_power 1 "5 % with the charger offline: refused"
rm -rf "$t/power"; mkdir "$t/power"
power BAT0 type=Battery capacity=80 status=Discharging
power hid type=Battery scope=Device capacity=3 status=Discharging
check_power 0 "a peripheral's low battery (scope Device) is not the phone's"
got=0
env ATOLL_SU_MIN_BATTERY=90 ATOLL_SU_TEST=1 ATOLL_SU_POWER="$t/power" "$helper" check-power || got=$?
[ "$got" = 1 ] && ok "the limit is a hook: 80 % under a 90 % limit is refused" || fail "the limit hook ($got)"

echo "the free space:"
got=0
run_helper check-space 1000000000000000 || got=$?
[ "$got" = 1 ] && ok "a download of 10^15 bytes does not fit" || fail "10^15 bytes: exit $got"
got=0
run_helper check-space 0 || got=$?
[ "$got" = 0 ] && ok "no download needs only the 200 MB to spare" || fail "0 bytes: exit $got (under 200 MB free?)"

echo "the restart rule:"
run_helper snapshot > "$t/before"
[ -s "$t/before" ] && ok "snapshot lists dpkg's packages" || fail "snapshot is empty"
r=$(run_helper restart-check "$t/before")
[ "$r" = no ] && ok "nothing changed: no restart" || fail "nothing changed: $r"
sed -i '/^Package: linux-image-x$/,/^$/s/^Version: 5.0$/Version: 5.1/' "$F/dpkg/status"
r=$(run_helper restart-check "$t/before")
case $r in "yes "*linux-image-x*) ok "a kernel changed: restart (\"$r\")" ;; *) fail "a changed kernel: $r" ;; esac
mkstatus "$F/dpkg"
sed -i '/^Package: libfoo$/,/^$/s/^Version: 1.0$/Version: 1.1/' "$F/dpkg/status"
r=$(run_helper restart-check "$t/before")
[ "$r" = no ] && ok "an app library alone: no restart" || fail "an app library: $r"
r=$(run_helper restart-check "$t/nofile")
[ "$r" = yes ] && ok "no snapshot: restart, what changed is not known" || fail "no snapshot: $r"
mkstatus "$F/dpkg"

echo "production:"
mkdir -p "$t/run"; echo state=hooked > "$t/run/status"
r=$(env ATOLL_SU_TEST=1 ATOLL_SU_RUN="$t/run" "$helper" status)
[ "$r" = state=hooked ] && ok "with ATOLL_SU_TEST=1 the hooks are read" || fail "the hook is not read: $r"
r=$(env -i PATH=/usr/bin:/bin ATOLL_SU_RUN="$t/run" "$helper" status)
[ "$r" = state= ] && ok "without it the hooks are inert (status reads /run/atoll-system-update)" ||
	fail "a hook works without ATOLL_SU_TEST: $r"
if [ "$(id -u)" != 0 ]; then
	got=0
	env -i PATH=/usr/bin:/bin "$helper" start > "$t/out" 2>&1 || got=$?
	[ "$got" = 1 ] && grep -q 'not root' "$t/out" && ok "start refuses a caller that is not root" ||
		fail "start as non-root: $got $(head -n 1 "$t/out")"
	got=0
	env -i PATH=/usr/bin:/bin "$helper" run > "$t/out" 2>&1 || got=$?
	[ "$got" = 1 ] && ok "run refuses a caller that is not root" || fail "run as non-root: $got"
fi
got=0
env -i PATH=/usr/bin:/bin "$helper" install foo > /dev/null 2>&1 || got=$?
[ "$got" = 2 ] && ok "a command that is not the helper's (a package name) is a usage error" || fail "unknown command: $got"

[ "$FAILS" = 0 ] && echo "ALL PASSED" || { echo "$FAILS FAILED"; exit 1; }
