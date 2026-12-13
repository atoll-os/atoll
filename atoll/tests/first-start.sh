#!/bin/sh
# first-start.sh [DIR]: atoll-first-start, the package that turns Atoll's first start on (first-start/ by default, or
# DIR with its files). atoll-first-start-due, the drop-in's ExecCondition, is run with a form directory of its own and a
# stand-in for systemctl; the drop-in and vendor.conf are read for what the fork and atoll-password expect of them.
# Nothing privileged runs.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
dir=${1:-$here/../first-start}
FAILS=0
check() { if [ "$2" = yes ]; then echo "  ok: $1"; else echo "  FAIL: $1"; FAILS=$((FAILS + 1)); fi; }
t=$(mktemp -d)
trap 'rm -rf "${t:?}"' EXIT
mkdir "$t/forms"
cat > "$t/systemctl" <<EOS
#!/bin/sh
echo "\$*" > "$t/systemctl.args"
[ -e "$t/shell-runs" ]
EOS
chmod 755 "$t/systemctl"
export ATOLL_FS_TEST=1 ATOLL_FS_FORM_DIR=$t/forms ATOLL_FS_SYSTEMCTL=$t/systemctl
due() { "$dir/atoll-first-start-due" "$t/stamp" > /dev/null 2>&1 && echo yes || echo no; }
not() { [ "$1" = no ] && echo yes || echo no; }
mark() { printf '%s\n' "$1" > "$t/forms/$(id -un)"; }

echo "atoll-first-start-due:"
touch "$t/shell-runs"
mark first
check "the mark, no stamp, the Atoll shell: due" "$(due)"
check "... asking systemctl about the Atoll shell of this user" \
	"$([ "$(cat "$t/systemctl.args")" = "--user --quiet is-active org.gnome.Shell@atoll.service" ] && echo yes || echo no)"
rm "$t/shell-runs"
check "another session's shell: not due" "$(not "$(due)")"
touch "$t/shell-runs" "$t/stamp"
check "the setup's stamp there: not due" "$(not "$(due)")"
rm "$t/stamp"
mark "pin 4"
check "a PIN of the owner's own (\"pin 4\"): not due" "$(not "$(due)")"
mark password
check "a password of the owner's own: not due" "$(not "$(due)")"
rm "$t/forms/$(id -un)"
check "no form file (an upgraded phone): not due" "$(not "$(due)")"
"$dir/atoll-first-start-due" > /dev/null 2>&1 && st=0 || st=$?
check "no STAMP argument: refused" "$(not "$([ $st = 0 ] && echo yes || echo no)")"
mark first
ATOLL_FS_TEST= ATOLL_FS_FORM_DIR=$t/forms "$dir/atoll-first-start-due" "$t/stamp" > /dev/null 2>&1 && st=0 || st=$?
# without ATOLL_FS_TEST the real /var/lib/atoll/screen-lock is read, which a build machine has no mark in
[ -e "/var/lib/atoll/screen-lock/$(id -un)" ] ||
	check "the stand-ins only with ATOLL_FS_TEST=1" "$([ $st != 0 ] && echo yes || echo no)"

echo "the drop-in:"
d=$dir/atoll-first-start.conf
check "upstream's ConditionPathExists dropped, the first condition line empty" \
	"$([ "$(grep -m1 '^Condition' "$d")" = 'ConditionPathExists=' ] && echo yes || echo no)"
check "upstream's other two conditions restated (never in GDM)" \
	"$(grep -qx 'ConditionUser=!@system' "$d" && grep -qx 'ConditionEnvironment=XDG_SESSION_CLASS=user' "$d" &&
		echo yes || echo no)"
check "the ExecCondition gives atoll-first-start-due vendor.conf's stamp" \
	"$(grep -qx "ExecCondition=/usr/libexec/atoll-first-start-due %E/$(sed -n 's/^stamp=//p' "$dir/vendor.conf")" "$d" &&
		echo yes || echo no)"

echo "vendor.conf:"
v=$dir/vendor.conf
check "existing-user mode on" "$(grep -qx 'enabled=true' "$v" && echo yes || echo no)"
cmd=$(sed -n 's/^password_command=//p' "$v")
check "the password page's program is atoll-password's ($cmd)" \
	"$(grep -qx "password/$(basename "$cmd") $(dirname "${cmd#/}")" "$here/../debian/atoll-password.install" &&
		echo yes || echo no)"
check "the PIN page is a new-user page it shows" \
	"$(sed -n 's/^new_user_pages=//p' "$v" | tr ';' '\n' | grep -qx password && echo yes || echo no)"
skip=$(sed -n 's/^skip=//p' "$v" | tr ';' '\n')
for p in language network mobile_network timezone password summary; do
	check "$p is not skipped" "$(echo "$skip" | grep -qx "$p" && echo no || echo yes)"
done
for p in account software parental_controls; do
	check "$p is skipped" "$(echo "$skip" | grep -qx "$p" && echo yes || echo no)"
done
[ $FAILS -eq 0 ] && echo "all ok" || echo "$FAILS failed"
exit $FAILS
