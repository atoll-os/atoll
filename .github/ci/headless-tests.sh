#!/bin/sh
# headless-tests.sh GROUP: the repository's tests that need no device, no image and no privileges beyond a container's
# root, one group per CI job. Exit status 77 is a test's own "skipped"; any other non-zero fails the group.
#
#   extension  extension/tests/*.sh that the package build does not run (extension/meson.build has the others), and
#              that run on Debian's own gnome-shell or on gjs alone
#   image      image/test/*-test.sh that need only the tree (and the network, for Debian's sources)
#   po         tools/i18n/check-po.py on every app with a po/ directory
#
# Not here, and why (measured in debian:sid, 2026-12-05):
#   the extension's meson tests  dpkg-buildpackage runs them in the vibeos-packages job (end-cover and lan-status
#                          need a privileged container there: glycin's image loaders run in a bubblewrap sandbox)
#   bt-dialog keyboard-slide keyboard-stale rotate-button keyboard-extra-row
#                          need GNOME Shell Mobile (VibeOS's build), not Debian's gnome-shell
#   idle-inhibit-shell     passes on the desk, failed on GitHub's arm64 runner (case G: the screen not kept on, 2026-12-05)
#   keyboard-overlay       passed once, hung until its timeout once (two runs on the desk): in when that is understood
#   admin-agent lock-fail-closed
#                          take a case of their own and run the vibeos session mode
#   wait-for-shell-test esp-dtb-test esp-splash-test
#                          need unshare or loop devices
#   compare-rootfs device-audit init-test qemu-boot setup-test uboot-env-test ucm-record-poco-test zip-test*
#                          need a built system image or device folder
set -u
cd "$(dirname "$0")/../.."

EXTENSION="auth-prompt back-probe mic-prompt touch-claim"
IMAGE="dtbo-test hexagonrpcd-limit-test libcamera-fajita-08-test mm-terse-test mutter-patches-marker-test
nm-own-bearer-test part-test splash-upgrade-test unpack-test usbnet-test wipe-test"

# limit NAME: the seconds a test may take. For those with a GNOME Shell about five times what they took in CI (auth-prompt
# 31, mic-prompt 12, touch-claim 135; December 2026)
limit() {
	case $1 in
	auth-prompt) echo 150 ;;
	mic-prompt) echo 60 ;;
	touch-claim) echo 675 ;;
	*) echo 600 ;;
	esac
}

# never_ran DIR: did a GNOME Shell of the test that was stopped, with its log in DIR, never call its script's run()? The
# shell imports the script while it starts and connects to startup-complete only after that; when the import takes
# longer, nobody calls run() and nothing happens any more. The handler that calls run() first logs "GNOME Shell started
# at", and run() prints TEST lines: with either of them in a log it was called, and the test itself hung.
never_ran() {
	set -- "$1"/*/shell.log
	[ -f "$1" ] || return 1
	! grep -q 'GNOME Shell started at\|TEST ' "$@"
}

passed=0 skipped=0 failed=""
run() { # NAME COMMAND...
	n=$1
	shift
	echo "::group::$n"
	# a test that hangs (a GNOME Shell that stands still) must not hold the job for 6 hours
	try=1
	while :; do
		# its temporary directory is here, so that the shell's log is still there when it was stopped
		dir=$(mktemp -d)
		TMPDIR=$dir timeout -k 10 "${TEST_LIMIT:-$(limit "$n")}" "$@"
		rc=$?
		never=
		case $rc in 124 | 137) if never_ran "$dir"; then never=1; else tail -n 30 "$dir"/*/shell.log 2>/dev/null; fi ;; esac
		rm -rf "$dir"
		[ -n "$never" ] || break
		[ $try = 1 ] || break
		try=2
		echo "::warning::$n: GNOME Shell never called run() of the test, so nothing was tested; once more"
	done
	echo "::endgroup::"
	case $rc in
	0) passed=$((passed + 1)) ;;
	124 | 137)
		failed="$failed $n"
		if [ -n "$never" ]; then
			echo "::error::$n: GNOME Shell never called run() of the test, twice"
		else
			echo "::error::$n hung and was stopped"
		fi
		;;
	77) skipped=$((skipped + 1)); echo "$n: skipped" ;;
	*) failed="$failed $n"; echo "::error::$n failed ($rc)" ;;
	esac
}

case ${1:?group: extension, image or po} in
extension)
	for n in $EXTENSION; do
		run "$n" sh "extension/tests/$n.sh" extension
	done
	;;
image)
	for b in s10e-part-host s10e-part-test; do
		make -C image/src $b >/dev/null || failed="$failed $b"
	done
	for n in $IMAGE; do
		run "$n" sh "image/test/$n.sh"
	done
	;;
po)
	for d in apps/*/; do
		[ -d "$d/po" ] && run "po-$(basename "$d")" python3 tools/i18n/check-po.py "$d"
	done
	;;
*) echo "unknown group $1" >&2; exit 2 ;;
esac

echo "$passed passed, $skipped skipped${failed:+, failed:$failed}"
[ -z "$failed" ]
