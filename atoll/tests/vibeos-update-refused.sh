#!/bin/sh
# VibeOS's system update is refused where atoll-updates is installed: the polkit rule, run in gjs with a stand-in for
# polkit's object, answers NO for VibeOS's action and nothing for any other, and the action is the one VibeOS's policy
# names. Not here: polkitd itself.
#
# vibeos-update-refused.sh [PKG.deb]  the rule in updates/ next to tests/, or as the .deb installs it
set -eu
here=$(cd "$(dirname "$0")" && pwd)
FAILS=0
ok() { echo "  ok: $*"; }
fail() { echo "  FAIL: $*"; FAILS=$((FAILS + 1)); }
t=$(mktemp -d)
trap 'rm -rf "$t"' EXIT
rules=$here/../updates/40-atoll-no-vibeos-update.rules
if [ -n "${1:-}" ]; then
	dpkg-deb -x "$1" "$t/root"
	rules=$t/root/usr/share/polkit-1/rules.d/40-atoll-no-vibeos-update.rules
fi
policy=$here/../../apps/installer/data/org.vibeos.system-update.policy.in

echo "VibeOS's system update ($rules)"
{
	echo 'let rule; const polkit = { Result: { NO: "no", YES: "yes", NOT_HANDLED: "-" }, addRule(f) { rule = f; } };'
	cat "$rules"
	echo 'for (const id of ARGV) print(rule({ id }, { local: true, active: true, user: "user" }));'
} > "$t/rule.js"
id=$(sed -n 's/.*<action id="\([^"]*\)".*/\1/p' "$policy")
[ -n "$id" ] && ok "VibeOS's action: $id" || fail "no action in $policy"
[ "$(gjs "$t/rule.js" "$id" 2>&1)" = no ] && ok "refused, also for the active session" || fail "not refused"
others=$(gjs "$t/rule.js" org.atoll.system-update org.freedesktop.packagekit.system-update org.vibeos.system-update.x 2>&1 | sort -u)
[ "$others" = - ] && ok "every other action is left to its own policy" || fail "others: $others"
[ $FAILS = 0 ] || { echo "$FAILS failed"; exit 1; }
echo "all passed"
